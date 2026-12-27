/**
 * Zero-Config Test Application Setup
 *
 * @module testing
 *
 * Creates a fully functional test application with DI container,
 * fluent request builder, and automatic cleanup.
 *
 * @example
 * ```typescript
 * describe("UserController", () => {
 *   let test: TestAppResult;
 *   beforeAll(async () => {
 *     test = await createTestApp(App, {
 *       autoCleanup: false,
 *     });
 *   });
 *   afterAll(() => test.cleanup());
 *
 *   it("returns the user list", () =>
 *     test.request.get("/users").expectStatus(200).execute());
 * });
 * ```
 */

import { Container } from "../di/inversify.js";
import { AppFactory } from "../application/application-factory.js";
import {
  IWebServer,
  IWebServerBuilder,
  IWebServerConstructor,
} from "@expressots/shared";
import {
  CreateTestAppOptions,
  TestAppResult,
  ITestApp,
  ServiceIdentifier,
  MockProviderConfig,
} from "./testing.interfaces.js";
import type { App } from "@expressots/core-v5";
import { createFluentRequest, isV5App } from "@expressots/core-v5/testing";
import { valueOfMock } from "./mock-value.js";
import { useOneClientAddress } from "./one-client-address.js";
import { createV5TestApp } from "./v5-test-app.js";
import { Logger } from "../provider/logger/logger.provider.js";
import {
  devWarningsEnabled,
  startupWarning,
} from "../diagnostics/dev-warning.js";
import { FrameworkError } from "@expressots/core-v5/diagnostics";

/**
 * HTTP Server interface for cleanup.
 */
interface HTTPServer {
  address: () => { port: number } | null;
  close: (callback?: (err?: Error) => void) => void;
  closeIdleConnections?: () => void;
  closeAllConnections?: () => void;
  listening?: boolean;
  destroy?: () => void;
}

/** The parts of an application that closing one uses, if it has them. */
interface Closable {
  close?: () => Promise<void>;
  getHttpServer?: () => Promise<HTTPServer>;
  stop?: () => Promise<void>;
}

/** Close a server that still listens, with the connections to it. */
async function closeServer(server: HTTPServer | null): Promise<void> {
  if (!server || server.listening === false) return;
  await new Promise<void>((resolve) => {
    const timeout = setTimeout(resolve, 5000);
    server.close(() => {
      clearTimeout(timeout);
      resolve();
    });
    server.closeAllConnections?.();
  });
}

/**
 * Internal test app wrapper that implements ITestApp interface.
 */
class TestApp implements ITestApp {
  private server: unknown;
  private _container: Container;
  private overrides: Map<ServiceIdentifier, unknown> = new Map();
  private logger?: Logger;
  private closing?: Promise<void>;

  constructor(
    private appInstance: IWebServerBuilder,
    container: Container,
    /** Whether closing stops the application too: the `shutdown` option. */
    private readonly shutdown: boolean,
    /** Puts back `process.env`. */
    private readonly restoreEnv: () => void,
  ) {
    this._container = container;
  }

  /**
   * Get the underlying HTTP server.
   */
  getHttpServer(): unknown {
    return this.server;
  }

  /**
   * Set the HTTP server reference.
   */
  setHttpServer(server: unknown): void {
    this.server = server;
  }

  /**
   * Stop the application and close its server, once. The environment is still
   * there for the shutdown hooks, and is put back after them.
   */
  close(): Promise<void> {
    return (this.closing ??= (
      this.shutdown ? this.stop() : this.closeOnly()
    ).finally(() => {
      this.restoreEnv();
      const index = activeTestApps.indexOf(this);
      if (index > -1) activeTestApps.splice(index, 1);
    }));
  }

  /** Close the server without the shutdown hooks. */
  private async closeOnly(): Promise<void> {
    // First, try to close via app instance if it has close method
    const app = this.appInstance as IWebServerBuilder & Closable;
    if (app && typeof app.close === "function") {
      await app.close();
      return;
    }

    const httpServer = await this.findServer();

    // Close the HTTP server
    if (httpServer && typeof httpServer.close === "function") {
      // Close idle connections first for faster cleanup (like AppExpress does internally)
      if (typeof httpServer.closeIdleConnections === "function") {
        httpServer.closeIdleConnections();
      }

      // Close the server with proper error handling
      await new Promise<void>((resolve) => {
        const timeout = setTimeout(() => {
          // Force destroy if close takes too long
          if (httpServer && typeof httpServer.destroy === "function") {
            httpServer.destroy();
          }
          resolve();
        }, 5000); // 5 second timeout

        httpServer!.close((err) => {
          clearTimeout(timeout);
          if (err) {
            // Don't fail on close error - just log and resolve
            // This matches AppExpress graceful shutdown behavior
            console.log(`Note: Test server close returned: ${err?.message}`);
          }
          resolve();
        });
      });
    }
  }

  /**
   * Close the application and stop it as a signal does: the providers'
   * `shutdown()`, `serverShutdown()`, the server, and its signal handlers go.
   * It rejects if `serverShutdown()` does, once the server is closed; `stop()`
   * leaves it open then. An error in a `shutdown()` is logged with the name of
   * its provider.
   */
  private async stop(): Promise<void> {
    const app = this.appInstance as IWebServerBuilder & Closable;
    const server = await this.findServer();
    try {
      await app.close?.();
    } finally {
      try {
        await app.stop?.();
      } finally {
        await closeServer(server);
      }
    }
  }

  /**
   * Close what a start that failed left open. It never rejects: the error of
   * the start is the one the caller gets.
   */
  async abandon(): Promise<void> {
    const server = await this.findServer();
    try {
      await this.close();
      await closeServer(server);
    } catch (error) {
      console.error("Closing the application that did not start failed", error);
      await closeServer(server).catch(() => undefined);
    }
  }

  /** The HTTP server, if there is one yet. */
  private async findServer(): Promise<HTTPServer | null> {
    const app = this.appInstance as IWebServerBuilder & Closable;
    if (app && typeof app.getHttpServer === "function") {
      try {
        const server = await app.getHttpServer();
        if (server) return server;
      } catch {
        // Server might not be initialized, try fallback
      }
    }
    return (this.server as HTTPServer | undefined) ?? null;
  }

  /**
   * Get a service from the container.
   */
  get<T>(serviceIdentifier: ServiceIdentifier<T>): T {
    // Check for overrides first
    if (this.overrides.has(serviceIdentifier)) {
      return this.overrides.get(serviceIdentifier) as T;
    }
    return this._container.get<T>(serviceIdentifier as symbol | string);
  }

  /**
   * Check if a service is bound in the container.
   */
  isBound<T>(serviceIdentifier: ServiceIdentifier<T>): boolean {
    return this._container.isBound(serviceIdentifier as symbol | string);
  }

  /**
   * Override a provider with a mock.
   */
  overrideProvider<T>(
    serviceIdentifier: ServiceIdentifier<T>,
    mock: Partial<T>,
  ): void {
    this.overrides.set(serviceIdentifier, mock);

    // Rebind in container if already bound
    const id = serviceIdentifier as symbol | string;
    if (this._container.isBound(id)) {
      this._container.rebind(id).toConstantValue(mock as T);
    } else {
      this._container.bind(id).toConstantValue(mock as T);
    }
  }

  /**
   * Get the DI container.
   */
  get container(): Container {
    return this._container;
  }

  /**
   * Get the app instance.
   */
  getAppInstance(): IWebServerBuilder {
    return this.appInstance;
  }
}

/**
 * Internal state for managing test apps.
 */
const activeTestApps: Array<Pick<ITestApp, "close">> = [];

/** `process.env` before the first of the v4 test apps that are open now. */
let envBefore: NodeJS.ProcessEnv | undefined;
let envUsers = 0;

/**
 * Set the variables of a test, and give what puts `process.env` back. While
 * another test app is open, only these variables go back; the last one to
 * close puts back everything, also what an application set itself.
 */
function setTestEnv(env: Record<string, string> | undefined): () => void {
  envBefore ??= { ...process.env };
  envUsers++;
  const before = { ...process.env };
  Object.assign(process.env, env, { NODE_ENV: "test" });
  return () => {
    if (--envUsers === 0) {
      const all = envBefore ?? {};
      envBefore = undefined;
      putBack(new Set(Object.keys({ ...process.env, ...all })), all);
    } else putBack(Object.keys(env ?? {}), before);
  };
}

/** In place: a copy in `process.env` would no longer be the environment. */
function putBack(names: Iterable<string>, from: NodeJS.ProcessEnv): void {
  for (const name of names) {
    const value = from[name];
    if (value === undefined) delete process.env[name];
    else if (process.env[name] !== value) process.env[name] = value;
  }
}

/**
 * Create a fully functional test application with zero configuration.
 *
 * @layer public
 * @audience application-developers
 * @concept testing
 *
 * This function provides:
 * - One-line test app creation
 * - Full DI container access
 * - Fluent HTTP request builder
 * - Automatic cleanup
 *
 * @param AppClass - The application class to test, or a v5 application
 * @param options - Optional configuration
 * @returns Test app result with app, container, and request builder. If the
 * start fails, for example in a provider's `bootstrap()`, it closes the
 * server and rejects with that error.
 *
 * `cleanup()` stops the application as a signal does: it runs the providers'
 * `shutdown()` and `serverShutdown()` and closes the server, so a pool or a
 * timer of the application does not keep the test process open. Then it puts
 * back `process.env`. With `shutdown: false` it only closes the server.
 *
 * Requests to `baseUrl` always come from the same client address within an
 * application, so a rate limit counts them together. Which loopback address it
 * is depends on the machine, so do not expect a certain one. To test with two
 * clients, write `127.0.0.1` and `[::1]` in the URL.
 *
 * @example
 * ```typescript
 * // Simplest usage - zero config
 * const { app, container, request } = await createTestApp(App);
 *
 * // With mock providers
 * const { app, request } = await createTestApp(App, {
 *   mockProviders: [
 *     { provide: UserService, useValue: mockUserService }
 *   ]
 * });
 *
 * // With custom environment
 * const { app, request } = await createTestApp(App, {
 *   env: {
 *     DATABASE_URL: "memory://test",
 *     JWT_SECRET: "test-secret"
 *   }
 * });
 * ```
 *
 * **A v5 application** (`createApp()` from `@expressots/core/next`) takes the
 * same call, and the same requests and assertions work on it:
 *
 * ```typescript
 * import { app } from "../src/app";
 *
 * let test: TestAppResult;
 * beforeAll(async () => {
 *   test = await createTestApp(app);
 * });
 * afterAll(() => test.cleanup());
 *
 * it("lists users", () =>
 *   test.request.get("/api/users").expectStatus(200).execute());
 * ```
 *
 * Each call makes the application again from its modules, with
 * `mockProviders` in place and `env` set, and runs `start()`; `cleanup()`
 * waits for `waitUntil()` work and runs `stop()`. If `bootstrap()` fails,
 * `createTestApp()` rejects with its error. Requests go to the fetch handler
 * in process, with no port.
 *
 * What differs from v4:
 * - `autoCleanup` is off unless you pass `true`: call `cleanup()` in `afterAll`.
 * - A route answers 200 unless it says `status`, a `@POST` too (v4: 201), and
 *   204 when its handler returns `undefined`.
 * - Every error is a problem document (RFC 9457): read `title`, `detail` and
 *   `errorCode`. 401 carries `WWW-Authenticate`, and a refusal never says
 *   which role was missing.
 * - There is no HTTP server, so none of the headers one adds (`content-length`,
 *   `date`), and `statusText` is empty. `port` is 0 and `getHttpServer()`
 *   throws: to test over a socket, use `serve(app, { port: 0 })` from
 *   `@expressots/micro/node`.
 * - Every request comes from 127.0.0.1, so `rateLimit()` counts them together.
 *   A limit keeps its count for as long as the module that made it is loaded,
 *   also when a later `createTestApp()` takes the same `app`.
 * - Providers are wired before the first request, so replace them with
 *   `mockProviders`: `overrideProvider()` and `container.rebind()` throw
 *   (EXP4007).
 * - `env` sets `process.env`, as for v4, and is seen by constructors and
 *   `bootstrap()`, not by code that ran when the module was imported.
 *   Handlers get no `env` binding: for a Worker's, call `app.handler()`.
 */
export function createTestApp(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  app: App<any>,
  options?: CreateTestAppOptions,
): Promise<TestAppResult>;
export function createTestApp<T extends IWebServer>(
  AppClass: IWebServerConstructor<T>,
  options?: CreateTestAppOptions,
): Promise<TestAppResult>;
export async function createTestApp<T extends IWebServer>(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  AppClass: IWebServerConstructor<T> | App<any>,
  options: CreateTestAppOptions = {},
): Promise<TestAppResult> {
  warnOfOptionsWithoutEffect(options);

  if (isV5App(AppClass)) {
    const result = await createV5TestApp(AppClass, options);
    const { app } = result;
    activeTestApps.push(app);
    const cleanup = async (): Promise<void> => {
      const index = activeTestApps.indexOf(app);
      if (index > -1) activeTestApps.splice(index, 1);
      await app.close();
    };
    // Off unless asked for: Jest takes no afterAll() inside beforeAll(), which
    // is where this is called.
    if (options.autoCleanup) registerCleanupHook(cleanup);
    return { ...result, cleanup };
  }

  // Set up test environment variables
  const restoreEnv = setTestEnv(options.env);

  // Set once the application starts: what to close if that fails.
  let started: TestApp | undefined;
  try {
    // Create the app instance using AppFactory
    const appInstance = await AppFactory.create(AppClass);

    // Get the container from the app
    // Note: AppExpress stores container in private property
    type AppWithContainer = IWebServerBuilder & {
      container?: { Container?: Container };
      _container?: Container;
    };
    const appWithContainer = appInstance as AppWithContainer;
    const container =
      appWithContainer.container?.Container ||
      appWithContainer._container ||
      getContainerFromApp(appInstance, AppClass.name);

    if (options.shutdown && !(appInstance as Closable).stop) {
      throw new FrameworkError(
        "createTestApp() cannot take { shutdown: true }: the application has no stop().",
        "EXP4015",
        {
          requestedBy: AppClass.name,
          why: "with this option cleanup() stops the application through its stop().",
          fix: "remove the option, and close in the test what the application opened, or let its class extend AppExpress, which has stop().",
        },
      );
    }

    // Create test app wrapper
    const testApp = new TestApp(
      appInstance,
      container,
      options.shutdown ?? typeof (appInstance as Closable).stop === "function",
      restoreEnv,
    );

    // Apply mock providers
    if (options.mockProviders && options.mockProviders.length > 0) {
      applyMockProviders(testApp, options.mockProviders);
    }

    // Start the server on a random port
    const port = options.port ?? 0;
    started = testApp;
    await appInstance.listen(port, {
      appName: "Test App",
      appVersion: "1.0.0",
    });

    // Get the HTTP server instance (AppExpress has getHttpServer method)
    type AppWithHttpServer = IWebServerBuilder & {
      getHttpServer?: () => Promise<HTTPServer>;
    };
    const appWithServer = appInstance as AppWithHttpServer;

    let httpServer: HTTPServer | null = null;
    let actualPort = port;

    if (typeof appWithServer.getHttpServer === "function") {
      try {
        httpServer = (await appWithServer.getHttpServer()) as HTTPServer;
        // Get the actual port from the server
        const address = httpServer.address();
        if (
          address &&
          typeof address === "object" &&
          address !== null &&
          "port" in address
        ) {
          actualPort = (address as { port: number }).port;
        }
      } catch (error) {
        // If getHttpServer fails, try to get port from app instance
        const appWithPort = appInstance as IWebServerBuilder & {
          port?: number;
        };
        if (appWithPort.port !== undefined) {
          actualPort = appWithPort.port;
        }
      }
    } else {
      // Fallback: try to get port from app instance directly
      const appWithPort = appInstance as IWebServerBuilder & {
        port?: number;
      };
      if (appWithPort.port !== undefined) {
        actualPort = appWithPort.port;
      }
    }

    // Store HTTP server reference for cleanup
    if (httpServer) {
      testApp.setHttpServer(httpServer);
      useOneClientAddress(httpServer);
    }

    // Track active test apps for cleanup
    activeTestApps.push(testApp);

    const baseUrl = `http://localhost:${actualPort}`;

    const cleanup = (): Promise<void> => testApp.close();

    // Set up auto-cleanup if enabled
    if (options.autoCleanup !== false) {
      // Register cleanup with test framework
      registerCleanupHook(cleanup);
    }

    // Create fluent request builder
    const requestBuilder = createFluentRequest(baseUrl);

    return {
      app: testApp,
      container,
      request: requestBuilder,
      port: actualPort,
      baseUrl,
      cleanup,
    };
  } catch (error) {
    if (started) {
      await started.abandon();
    } else {
      // AppExpress holds back all output from its constructor to listen(). It
      // would hold back this error too: Jest then says "1 failed" and no more.
      (AppClass as { disableBuffering?: () => void }).disableBuffering?.();
      restoreEnv();
    }
    throw error;
  }
}

/** The options that do nothing, and what to do instead. */
const WITHOUT_EFFECT = {
  skipModules: {
    why: "the application loads all its modules.",
    fix: "remove it. To keep a dependency out of the test, replace its provider: mockProviders: [{ provide, useValue }].",
  },
  enableLogging: {
    why: "requests are logged by the application's own middleware.",
    fix: "remove it. To log requests in tests, call this.Middleware.logger({ disableInTest: false }) in configureServices(), or in v5 put requestLog() in the middleware of createApp().",
  },
} as const;

/** Say, once per process, that an option the test sets does nothing. */
function warnOfOptionsWithoutEffect(options: CreateTestAppOptions): void {
  for (const name of ["skipModules", "enableLogging"] as const) {
    if (options[name] === undefined || !devWarningsEnabled()) continue;
    // Not devWarning(): Jest loads that anew for every test file.
    startupWarning(
      "EXP4015",
      () => ({
        summary: `The ${name} option of createTestApp() does nothing.`,
        details: WITHOUT_EFFECT[name],
      }),
      name,
    );
  }
}

/**
 * Apply mock providers to the test app.
 */
function applyMockProviders(
  testApp: TestApp,
  providers: Array<MockProviderConfig>,
): void {
  for (const provider of providers) {
    testApp.overrideProvider(
      provider.provide as ServiceIdentifier,
      valueOfMock(provider, "createTestApp()") as Partial<unknown>,
    );
  }
}

/**
 * Try to get container from app instance.
 */
function getContainerFromApp(
  appInstance: IWebServerBuilder,
  requestedBy: string,
): Container {
  // Try different possible container locations
  const possiblePaths = [
    "container",
    "_container",
    "appContainer",
    "Container",
  ];

  for (const path of possiblePaths) {
    const appRecord = appInstance as unknown as Record<string, unknown>;
    const containerOrWrapper = appRecord[path] as
      { Container?: Container } | Container | undefined;
    if (containerOrWrapper) {
      // Could be the container wrapper or the container itself
      if ("Container" in containerOrWrapper && containerOrWrapper.Container) {
        return containerOrWrapper.Container;
      }
      if (containerOrWrapper instanceof Container) {
        return containerOrWrapper;
      }
    }
  }

  throw new FrameworkError(
    "Could not find the DI container of the application.",
    "EXP1014",
    {
      requestedBy,
      why: `createTestApp() registers the mocks in it, and looked for it in ${possiblePaths.join(", ")}.`,
      fix: "let the class extend AppExpress from @expressots/adapter-express, and leave its container in place.",
    },
  );
}

/**
 * Register cleanup hook with test framework (Jest/Vitest).
 */
function registerCleanupHook(cleanup: () => Promise<void>): void {
  // Try to register with global afterAll/afterEach
  // This works with both Jest and Vitest
  type GlobalWithTestHooks = typeof globalThis & {
    afterAll?: (fn: () => Promise<void>) => void;
  };
  const globalWithHooks = globalThis as GlobalWithTestHooks;
  if (typeof afterAll === "function") {
    afterAll(cleanup);
  } else if (typeof globalWithHooks.afterAll === "function") {
    globalWithHooks.afterAll(cleanup);
  }
}

/**
 * Cleanup all active test apps.
 * Useful for cleanup in test teardown.
 */
export async function cleanupAllTestApps(): Promise<void> {
  const cleanupPromises = activeTestApps.map((app) => app.close());
  await Promise.all(cleanupPromises);
  activeTestApps.length = 0;
}

/**
 * Get the count of active test apps.
 * Useful for debugging test cleanup issues.
 */
export function getActiveTestAppCount(): number {
  return activeTestApps.length;
}
