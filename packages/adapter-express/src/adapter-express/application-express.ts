import express from "express";
import { Server as HTTPServer, type RequestListener } from "http";
// Node built-ins used by the port-conflict handling in listen(). Imported
// statically: as `await import(...)` they compile to a dynamic import that
// Jest's CJS VM cannot execute without --experimental-vm-modules, which
// made createTestApp() — and therefore the default scaffold's own test
// suite — fail for every user.
import { execFile } from "node:child_process";
import * as net from "node:net";
import { constants } from "node:os";
import { Writable } from "node:stream";
import { setImmediate as nextTurn } from "node:timers/promises";
import { promisify } from "node:util";
import * as logBuffer from "./log-buffer.js";

// Note: We use the global `process` object directly instead of importing it
// because signal handlers (SIGTERM, SIGINT, etc.) don't work correctly when
// process is imported as an ES module in CommonJS compiled code.

import {
  AppContainer,
  ApplicationMetrics,
  Console,
  ExpressoMiddleware,
  IConsoleMessage,
  IMiddleware,
  INTERCEPTOR_METADATA_KEY,
  LifecycleRegistry,
  Logger,
  Middleware,
  ProviderManager,
  BannerGenerator,
  MetricsCollector,
  BannerConfig,
  resolveBannerConfig,
  BannerData,
  ClassValidatorAdapter,
  FrameworkError,
  describeCheckFailure,
  isCheckRun,
  reportCheckResult,
  warnOfCustomScopes,
} from "@expressots/core";

/**
 * Metadata key used by `@provide` (and friends) in `@expressots/core`'s
 * binding-decorator module. The constant lives at an internal path
 * (`di/binding-decorator/constants`) so we hardcode the string here —
 * it's part of the framework's stable runtime contract and is what
 * `MetricsCollector` reads for its own `providers` count.
 */
const PROVIDE_METADATA_KEY = "inversify-binding-decorators:provide";
import { Env, IWebServerPublic, RenderEngine, Server } from "@expressots/shared";

import { getModuleControllers, interfaces, schemaToJsonSchema } from "@expressots/core";
import { ExpressHandler, MiddlewareConfig } from "./application-express.types.js";
import { createDefaultErrorHandler } from "./express-utils/default-error-handler.js";
import { exitProcess } from "./express-utils/exit-process.js";
import { HttpStatusCodeMiddleware } from "./express-utils/http-status-middleware.js";
import { InversifyExpressServer } from "./express-utils/inversify-express-server.js";
import { StartCheck } from "./express-utils/start-check.js";
import {
  markAnswering,
  mountPath,
  mountPaths,
  normalizePrefix,
  toHandler,
  warnOfUnusedPaths,
  type MountedPath,
} from "./express-utils/path-middleware.js";
import { applyTrustProxy, checkTrustProxy, type TrustProxy } from "./express-utils/trust-proxy.js";
import { inTurns } from "./express-utils/turns.js";
import { ValidationService } from "./express-utils/validation-service.js";
import { setEngineEjs, setEngineHandlebars, setEnginePug } from "./render/engine.js";
import { AddressInfo } from "net";
import {
  getControllersFromMetadata,
  getControllersFromContainer,
  getControllerMethodMetadata,
  getControllerMetadata,
  type ControllerSource,
} from "./express-utils/utils.js";
import { getValidationMetadata } from "./express-utils/validation-decorators.js";
import {
  initializeStudio,
  stopStudio,
  isStudioEnabled,
  reportStudioRuntimeInfo,
  rescanStudioRoutes,
  refreshStudioContainer,
} from "./studio/index.js";

/** Where `serve()` of `@expressots/micro/node` finds what stops its `fallback`. */
const STOP = Symbol.for("expressots.micro.stop");

/** What `serve()` handles too, so nothing changes hands but the handler. */
const START_SIGNALS = ["SIGTERM", "SIGINT"] as const;

/** How long after a signal another one is its echo (npm and tsx pass theirs on), in milliseconds. */
const SIGNAL_ECHO = 200;

/**
 * On the listener an application has for a signal while it starts: whether it
 * was stopped cleanly, once it was. It tells the listeners of other
 * applications, with another copy of this package too, from the user's own.
 */
const START_LISTENER = Symbol.for("expressots.adapter-express.start-listener");

/**
 * Where the application keeps what `setTrustProxy()` checked. A symbol, so that
 * a field of its own named `trustProxy` is neither taken for it nor refused.
 */
const TRUST_PROXY = Symbol("expressots.trust-proxy");

interface StartListener {
  (signal: NodeJS.Signals): void;
  [START_LISTENER]: Promise<boolean>;
}

/**
 * Wait until `stream` has written what it was given. Not with its own `write`:
 * while an application starts that one only collects, and calls nobody back.
 */
const written = (stream: Writable): Promise<void> =>
  new Promise((resolve) => Writable.prototype.write.call(stream, "", "utf8", () => resolve()));

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * Options for `configContainer()`: the container's own, and which
 * controllers the application serves.
 * @public API
 */
export interface ConfigContainerOptions extends interfaces.ContainerOptions {
  /**
   * Which controllers the application serves.
   *
   * Left out, it serves the controllers its modules list, and a
   * controller that is loaded and in no module refuses the start.
   * `"listed"` serves the listed ones and leaves any other out.
   * `"discovered"` serves every loaded controller, listed or not.
   */
  controllers?: ControllerSource;
}

/**
 * The AppExpress class provides methods for configuring and running an Express application.
 * @class AppExpress
 * @implements {IWebServer} - Interface for the WebServer application implementation.
 * @method configure - Configures the InversifyJS container.
 * @method listen - Start listening on the given port and environment.
 * @method getRequestListener - Start without a port, to answer behind a v5 application.
 * @method stop - Run the shutdown hooks, as a signal does after `listen()`.
 * @method setGlobalRoutePrefix - Sets the global route prefix for the application.
 * @method setEngine - Configures the application's view engine based on the provided configuration options.
 * @method isDevelopment - Verifies if the current environment is development.
 */
export class AppExpress implements Server.IWebServer {
  protected logger: Logger = new Logger();
  private console: Console = new Console();
  private app: express.Application;
  private serverInstance: HTTPServer | null = null;
  private port: number;
  private environment?: Env.Environment;
  /**
   * The environment named in startup output.
   *
   * `environment` is set by `bootstrap()`. An app started another way
   * (`createTestApp`, a direct `listen()`) takes it from `NODE_ENV`. With
   * `test` this only affects what is printed, see `listen()`.
   */
  private displayEnvironment: string = "development";
  private appContainer: AppContainer;
  /** The controllers listed by the modules given to configContainer(). */
  private listedControllers: Set<NewableFunction> = new Set();
  /** What the application asked for; `undefined` when it did not say. */
  private controllerSource: ControllerSource | undefined;
  private globalPrefix: string = "/";
  private middlewareManager: IMiddleware;
  private middlewares: Array<ExpressHandler | MiddlewareConfig | ExpressoMiddleware> = [];
  private providerManager: ProviderManager;
  private renderOptions: RenderEngine.RenderOptions = {} as RenderEngine.RenderOptions;
  private lifecycleRegistry: LifecycleRegistry;
  private isShuttingDown: boolean = false;
  /** The start `getRequestListener()` made, so there is only one. */
  private portlessStart: Promise<RequestListener> | undefined;
  /** The shutdown a signal or `stop()` began, so its hooks run once. */
  private stopping: Promise<void> | undefined;
  /** The check of the latest start, for what stops the application. */
  private startCheck: StartCheck | undefined;
  /** Those `getRequestListener()` has started and nothing has stopped yet. */
  private static readonly startedWithoutPort = new Set<AppExpress>();
  private bannerGenerator: BannerGenerator | null = null;
  private bannerConfig: BannerConfig | undefined;
  /**
   * What `setTrustProxy()` was given; `undefined` leaves Express as it is.
   * `declare` emits no field: its computed key would run when the class is
   * defined, and bundlers would keep all of AppExpress in a `micro()` Worker.
   */
  declare private [TRUST_PROXY]: TrustProxy | undefined;
  private shutdownHandlers: Map<NodeJS.Signals, () => void> = new Map();
  private studioConfig: {
    enabled?: boolean;
    port?: number;
    dbPath?: string;
    serviceName?: string;
  } = {};
  /**
   * Latest snapshot of application metrics produced by `MetricsCollector`
   * during banner display. We cache it so that `reportStudioRuntimeInfo`
   * can forward the *runtime* provider/interceptor counts (which match
   * what the CLI banner shows) to the Studio Agent without recomputing.
   */
  private lastApplicationMetrics: ApplicationMetrics | null = null;
  /** Track active connections for force-close during shutdown */
  private activeConnections: Set<import("net").Socket> = new Set();
  /** Timeout for force-closing connections during shutdown (ms) */
  private shutdownTimeout: number = 5000;
  /** Number of retries when port is in use (for hot-reload scenarios) */
  private portRetryAttempts: number = 10;
  /** Delay between port retry attempts (ms) */
  private portRetryDelay: number = 500;

  // Log buffering for banner-first display.
  //
  // Buffering is **opt-in** and is activated either by:
  //   1. Constructing an `AppExpress` instance (the constructor calls
  //      `startLogBuffering()`), or
  //   2. The framework calling `AppExpress.startLogBuffering()` explicitly
  //      from `bootstrap()` so logs emitted during container/module setup
  //      are captured before the AppExpress instance even exists.
  //
  // Importing `@expressots/adapter-express` does NOT touch stdio. Test
  // harnesses, type-only consumers, and tooling that imports the module
  // without ever booting an app will see normal `process.stdout` /
  // `console.*` behavior. `micro()` calls `disableBuffering()` on entry
  // because it does not use the banner system.
  /**
   * Disable log buffering. Called by micro() to restore normal console output
   * since micro API doesn't use the banner system.
   * @public API
   */
  public static disableBuffering(): void {
    logBuffer.disableBuffering();
  }

  /**
   * Start buffering all console output for the banner-first display flow.
   * Captures both `console.*` and direct `process.stdout.write` / `process.stderr.write`
   * calls so they can be flushed in the correct order after the banner displays.
   *
   * Idempotent: calling this multiple times is safe.
   *
   * @public API — called by `bootstrap()` so logs emitted during container
   * setup are captured before the `AppExpress` instance exists. Also called
   * automatically inside the constructor as a safety net.
   */
  public static startLogBuffering(): void {
    logBuffer.startLogBuffering();
  }

  /**
   * Stop buffering but keep the buffered logs for later flushing.
   * This restores normal console/stdout output.
   *
   * `bootstrap()` of core calls this and {@link flushBufferedLogs} by name when
   * a start fails, so both keep their names.
   * @private
   */
  private static stopBuffering(): void {
    logBuffer.stopBuffering();
  }

  /**
   * Flush all buffered logs to stdout.
   * Should be called after stopBuffering() and after displaying the banner.
   * @private
   */
  private static flushBufferedLogs(): void {
    logBuffer.flushBufferedLogs();
  }

  constructor() {
    // Activate banner-first log buffering on first AppExpress construction.
    // Idempotent — bootstrap() typically called this earlier so logs emitted
    // during container/module setup were already buffered. micro() never
    // reaches this constructor; it explicitly disables buffering itself.
    AppExpress.startLogBuffering();
    try {
      this.globalConfiguration();
    } catch (error) {
      // Without bootstrap() nobody else would let the output go.
      logBuffer.releaseAtNextOutput();
      throw error;
    }
  }

  /**
   * Helper function to handle both sync and async method calls.
   * If the result has a `then`, awaits it; otherwise returns immediately.
   * @private
   */
  private async handleSyncOrAsync(result: void | Promise<void>): Promise<void> {
    if (typeof (result as { then?: unknown } | undefined)?.then === "function") {
      return await result;
    }
  }

  /**
   * Implement this method to set up global configurations for the server.
   * This method is called synchronously in the constructor before any other
   * server initialization methods. Use this method to configure global settings
   * that apply to the entire server application.
   *
   * Note: This method is synchronous and called during object construction.
   * For asynchronous initialization, use `configureServices()` instead.
   *
   * @abstract
   * @returns {void}
   * @public API
   */
  protected globalConfiguration(): void {}

  /**
   * Implement this method to set up required services or configurations before
   * the server starts. This is essential for initializing dependencies or settings
   * necessary for server operation. Supports both synchronous and asynchronous setup.
   *
   * @abstract
   * @returns {void | Promise<void>}
   * @public API
   */
  protected configureServices(): void | Promise<void> {}

  /**
   * Implement this method to execute actions or configurations after the server
   * has started. Use this for operations that need to run once the server is
   * operational. Supports both synchronous and asynchronous execution.
   *
   * The providers' `bootstrap()` runs after it. With {@link getRequestListener}
   * there is no server yet, and `getHttpServer()` throws here.
   *
   * @abstract
   * @returns {void | Promise<void>}
   * @public API
   */
  protected postServerInitialization(): void | Promise<void> {}

  /**
   * Implement this method to handle cleanup and final actions when the server
   * is shutting down. Ideal for closing resources, stopping tasks, or other
   * cleanup procedures to ensure a graceful server shutdown. Supports both
   * synchronous and asynchronous cleanup.
   *
   * The signal parameter indicates what triggered the shutdown:
   * - SIGTERM: Graceful termination (e.g., Kubernetes pod shutdown)
   * - SIGINT: User interrupt (e.g., Ctrl+C)
   * - SIGHUP: Terminal hangup
   * - SIGQUIT: Quit with core dump
   * - SIGBREAK: Windows break signal
   *
   * @abstract
   * @param signal - The signal that triggered the shutdown (optional for backward compatibility)
   * @returns {void | Promise<void>}
   * @public API
   */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  protected serverShutdown(signal?: NodeJS.Signals): void | Promise<void> {}

  /**
   * Performs graceful shutdown of the application.
   *
   * Shutdown sequence:
   * 1. Execute lifecycle shutdown hooks on all IShutdown providers
   * 2. Call user's serverShutdown hook
   * 3. Close the HTTP server to stop accepting new connections
   *
   * A step that fails keeps none of the later ones from running.
   *
   * @param signal - The signal that triggered the shutdown
   * @returns Promise that resolves when shutdown is complete, and rejects
   *   with the first error once every step has run
   * @internal
   */
  private async handleExit(signal?: NodeJS.Signals): Promise<void> {
    this.startCheck?.cancel();
    // Helper: race any drain against a hard cap. We never want a
    // misbehaving cleanup hook (OTel exporter, slow DB driver, user
    // shutdown promise that never resolves) to hold the whole exit
    // chain. Each phase gets its own bound — total fits inside the
    // watchdog of the signal handler in `listen()`.
    const withTimeout = async <T>(p: Promise<T> | T, ms: number): Promise<void> => {
      const value = Promise.resolve(p).then(() => {});
      const timer = new Promise<void>((resolve) => setTimeout(resolve, ms).unref());
      await Promise.race([value, timer]);
    };
    let failed: { error: unknown } | undefined;
    const attempt = async (step: () => void | Promise<void>, ms: number): Promise<void> => {
      try {
        await withTimeout(step(), ms);
      } catch (error) {
        // The caller gets the first one.
        if (failed)
          this.logger.error(`Error during shutdown: ${messageOf(error)}`, "adapter-express");
        failed ??= { error };
      }
    };

    // 1. Stop Studio Agent if running. We cap this at 1.5s — the agent
    //    itself caps its websocket drain at 500ms and OpenTelemetry at
    //    500ms, but auto-instrumentations can leave handles around so
    //    the wrapper close still occasionally drags. 1.5s is plenty.
    await attempt(stopStudio, 1500);

    // 2. Execute lifecycle shutdown hooks on all IShutdown providers.
    //    Capped at the user-configured shutdown timeout (default 5s).
    if (this.lifecycleRegistry) {
      await attempt(() => this.lifecycleRegistry.executeShutdown(signal), this.shutdownTimeout);
    }

    // 3. Call user's serverShutdown hook (also capped).
    await attempt(() => this.serverShutdown(signal), this.shutdownTimeout);

    // 4. Gracefully close the HTTP server with aggressive connection
    //    teardown. Order matters: we destroy *all* tracked connections
    //    immediately (not just idle ones) before calling `close()`,
    //    because otherwise an active keep-alive request would hold the
    //    `close` callback open until either its keep-alive timer
    //    expires (~5s) or the inner `forceCloseTimeout` fires. Killing
    //    connections up-front lets `close` resolve in the next tick.
    if (this.serverInstance) {
      await new Promise<void>((resolve) => {
        const forceCloseTimeout = setTimeout(() => {
          console.log(
            `⚠️  Force-closing ${this.activeConnections.size} active connections after ${this.shutdownTimeout}ms timeout`,
          );
          this.destroyAllConnections();
          resolve();
        }, this.shutdownTimeout);
        forceCloseTimeout.unref();

        this.serverInstance!.close((err) => {
          clearTimeout(forceCloseTimeout);
          if (err) {
            // Don't fail on close error during shutdown - just log it
            console.log(`Note: Server close returned: ${err.message}`);
          }
          resolve();
        });

        // Aggressively kill keep-alive sockets so `close` actually
        // resolves promptly. `closeAllConnections` is Node 18.2+; older
        // versions silently no-op via the optional-call.
        try {
          (
            this.serverInstance as unknown as { closeAllConnections?: () => void }
          ).closeAllConnections?.();
        } catch {
          // best-effort — destroy our tracked set as a fallback
        }
        this.destroyAllConnections();
      });
    }

    if (failed) throw failed.error;
  }

  /**
   * Destroy all active connections immediately.
   * Used during forced shutdown.
   * @private
   */
  private destroyAllConnections(): void {
    for (const socket of this.activeConnections) {
      try {
        socket.destroy();
      } catch {
        // Ignore errors during connection destruction
      }
    }
    this.activeConnections.clear();
  }

  /**
   * Track a new connection for shutdown management.
   * @private
   */
  private trackConnection(socket: import("net").Socket): void {
    this.activeConnections.add(socket);
    socket.once("close", () => {
      this.activeConnections.delete(socket);
    });
  }

  /**
   * Initialize the InversifyJS container with the provided modules and options.
   * @param appModules - An array of application modules to be loaded into the container.
   * @param containerOptions - Container global configuration options.
   * @option skipBaseClassChecks - Skip the base class checks for the container.
   * @option autoBindInjectable - Automatically bind the injectable classes.
   * @option defaultScope - The default scope to use for bindings.
   * @option controllers - Which controllers the application serves. By
   *   default those its modules list: a controller that is loaded and in
   *   no module refuses the start (EXP4002). `"listed"` serves the listed
   *   ones and leaves any other out without complaint. `"discovered"`
   *   serves every loaded controller, listed or not, as every application
   *   did until 4.3.
   *
   * @returns The configured AppContainer instance.
   * @public API
   */
  public configContainer(
    appModules: Array<interfaces.ContainerModule>,
    containerOptions?: ConfigContainerOptions,
  ): AppContainer {
    const { controllers, ...inversifyOptions } = containerOptions ?? {};
    this.controllerSource = controllers;
    this.appContainer = new AppContainer(inversifyOptions);

    if (!appModules) {
      this.logger.error("No modules provided for container configuration", "adapter-express");
      return;
    }

    this.appContainer.create(appModules);
    this.listedControllers = new Set(
      appModules.flatMap((module) => [...getModuleControllers(module)]),
    );

    this.providerManager = new ProviderManager(this.appContainer.Container);
    const baseMiddleware = new Middleware();

    // Create a wrapper that automatically injects container for exception filters
    this.middlewareManager = this.createMiddlewareWrapper(baseMiddleware);

    // Initialize lifecycle registry and discover providers implementing IBootstrap/IShutdown
    this.lifecycleRegistry = new LifecycleRegistry(this.appContainer.Container);
    this.lifecycleRegistry.discover();

    return this.appContainer;
  }

  /**
   * Creates a middleware wrapper that automatically injects container when exception filters are enabled
   * This allows users to simply set enableExceptionFilters: true without manually passing the container
   */
  private createMiddlewareWrapper(baseMiddleware: Middleware): IMiddleware {
    const container = this.appContainer?.Container;

    // Create a proxy that intercepts setErrorHandler calls
    return new Proxy(baseMiddleware, {
      get(target: Middleware, prop: string | symbol): unknown {
        if (prop === "setErrorHandler") {
          return function (options?: import("@expressots/core").ErrorHandlerOptions): void {
            // Automatically inject container if enableExceptionFilters is true and container is available
            const enhancedOptions: import("@expressots/core").ErrorHandlerOptions = {
              ...options,
              container:
                options?.enableExceptionFilters && container ? container : options?.container,
            };
            target.setErrorHandler(enhancedOptions);
          };
        }
        // Forward all other property access to the base middleware
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const value = (target as any)[prop];
        return typeof value === "function" ? value.bind(target) : value;
      },
    }) as IMiddleware;
  }

  /**
   * Get the ProviderManager instance.
   * @returns The ProviderManager instance.
   * @public API
   */
  public get Provider(): ProviderManager {
    return this.providerManager;
  }

  /**
   * Get the Middleware instance.
   * @returns The Middleware instance.
   * @public API
   */
  public get Middleware(): IMiddleware {
    return this.middlewareManager;
  }

  /**
   * Configures the Express application with the provided middleware entries.
   * @param app - The Express application instance.
   * @param middlewareEntries - An array of Express middleware entries to be applied.
   * @returns The entries that have a path, and where they are.
   */
  private configureMiddleware(
    app: express.Application,
    middlewareEntries: Array<ExpressHandler | MiddlewareConfig | ExpressoMiddleware>,
  ): Array<MountedPath> {
    const mounted: Array<MountedPath> = [];
    const warnOfUnusable = (middleware: unknown): void =>
      this.logger.warn(
        `Middleware ${middleware?.constructor?.name || "unknown"} does not have a 'use' or 'handler' method`,
        "application-express",
      );
    for (const entry of middlewareEntries) {
      const handler = toHandler(entry);
      if (handler) {
        app.use(handler);
      } else if (entry && "middlewares" in entry) {
        const at = mountPaths(this.globalPrefix, entry.path);
        mounted.push(mountPath(app, at, entry, warnOfUnusable));
      } else {
        warnOfUnusable(entry);
      }
    }
    return mounted;
  }

  /**
   * Create and configure the Express application.
   * @param container - The InversifyJS container.
   * @param middlewares - An array of Express middlewares to be applied.
   * @param studio - Whether the Studio agent, which opens a port, may start.
   * @param check - Gets what this start has to check at its end.
   * @returns The configured Application instance.
   */
  private async init(studio: boolean = true, check?: StartCheck): Promise<AppExpress> {
    if (!this.appContainer) {
      this.logger.error("No container provided for application configuration", "adapter-express");
      exitProcess(1);
    }

    // Create Express app early so it's available during configureServices for render()
    const tempApp = express();
    (this.Middleware as Middleware).setExpressApp(tempApp);

    // Initialize Studio Agent if available (adds middleware before user
    // middlewares). At this point we already know the port the user asked
    // us to listen on (set in `listen()` before `init()` is invoked) and
    // the configured global prefix, so forward both — the agent uses them
    // to populate the Studio Status page.
    // A check run starts nothing that listens, the Studio agent included:
    // a dev server may be running next to it on the same ports.
    if (studio && !isCheckRun()) {
      await initializeStudio(
        tempApp,
        {
          ...this.studioConfig,
          appPort: this.port,
          globalPrefix: normalizePrefix(this.globalPrefix),
        },
        this.appContainer,
      );
    }

    await this.handleSyncOrAsync(this.configureServices());
    if (this[TRUST_PROXY] !== undefined) applyTrustProxy(tempApp, this[TRUST_PROXY]);

    // The application has registered everything it registers.
    warnOfCustomScopes(this.appContainer.Container);

    const sortedMiddlewarePipeline = (this.Middleware as Middleware).getMiddlewarePipeline();
    const pipeline = sortedMiddlewarePipeline.map(({ middleware, condition }) =>
      // The function around a conditional middleware hides what is in it.
      condition ? markAnswering(middleware as object) : middleware,
    );

    this.middlewares.push(...(pipeline as Array<ExpressHandler>));

    /* Apply the status code to the response */
    this.middlewares.unshift(new HttpStatusCodeMiddleware(this.globalPrefix) as ExpressoMiddleware);

    const expressServer = new InversifyExpressServer(
      this.appContainer.Container,
      null,
      { rootPath: normalizePrefix(this.globalPrefix) },
      tempApp, // Pass tempApp to use the same Express app where studio middleware is registered
    );

    // The controllers this application serves are the ones its modules
    // list, unless it said otherwise.
    expressServer.setControllerSelection({
      listed: this.listedControllers,
      source: this.controllerSource,
    });

    // Pass ContentNegotiationService to InversifyExpressServer if available
    const contentNegotiationService = (
      this.Middleware as Middleware
    ).getContentNegotiationService();
    if (contentNegotiationService) {
      expressServer.setContentNegotiationService(contentNegotiationService);
    }

    // Pass ValidationService to InversifyExpressServer if validation is configured
    const validationConfig = (this.Middleware as Middleware).getValidationConfig?.();
    if (validationConfig) {
      // `ValidationService` and `ClassValidatorAdapter` are imported
      // statically, at the top of the file. As dynamic imports they broke
      // validation in the CJS build: `import("@expressots/core")` loads
      // core's ESM build as a second copy of the framework, and Jest
      // refuses any `import()` made by the code it runs, so an
      // application that enables validation could not start in a test.

      const validationService = new ValidationService();
      validationService.enable(validationConfig);

      // Register ClassValidatorAdapter by default
      const classValidatorAdapter = new ClassValidatorAdapter();
      validationService.getRegistry().register(classValidatorAdapter);

      // Register any additional adapters from config
      if (validationConfig.adapters) {
        for (const AdapterClass of validationConfig.adapters) {
          const adapter = new AdapterClass();
          validationService.getRegistry().register(adapter);
        }
      }

      expressServer.setValidationService(validationService);
    } else {
      // The application did not call addValidation(). A schema named in
      // a decorator, as in @validatedBody(Schema), is applied all the
      // same: the decorator says the value is validated. Nothing is
      // inferred from types or field names in this state.
      const validationService = new ValidationService();
      validationService.enableExplicitOnly();
      expressServer.setValidationService(validationService);
    }

    let mounted: Array<MountedPath> = [];
    expressServer.setConfig((app: express.Application) => {
      mounted = this.configureMiddleware(app, this.middlewares);
    });

    // A missing route and a failed validation answer in the shape the
    // application chose for its errors.
    const problemJson = (this.Middleware as Middleware).isProblemJsonEnabled?.() ?? false;
    expressServer.setProblemJson(problemJson);

    expressServer.setErrorConfig((app: express.Application) => {
      // With no handler registered, the framework answers itself outside
      // production. Express's HTML page stays the answer in production.
      const errorHandler =
        this.Middleware.getErrorHandler() ?? createDefaultErrorHandler(this.logger);
      app.use(errorHandler as express.ErrorRequestHandler);
    });

    this.app = expressServer.build();
    if (check) check.report = expressServer.interceptorCheck;
    warnOfUnusedPaths(this.app, expressServer, normalizePrefix(this.globalPrefix), mounted);
    return this;
  }

  /**
   * Build the application: all of a start that comes before the port. In a
   * check run it reports and ends the process instead of returning.
   */
  private async prepare(studio: boolean, check: StartCheck): Promise<void> {
    try {
      await this.init(studio, check);
      await this.configEngine();

      this.app.set("env", this.environment);

      // Stop buffering and restore normal output (but don't flush yet)
      AppExpress.stopBuffering();

      // Flush all buffered logs that were captured during initialization
      AppExpress.flushBufferedLogs();
    } catch (error) {
      // Ensure buffering is stopped and logs are flushed even on error
      AppExpress.stopBuffering();
      AppExpress.flushBufferedLogs();
      if (isCheckRun()) {
        reportCheckResult({ ok: false, error: describeCheckFailure(error) });
      }
      throw error;
    }

    // A check run ends here. Everything above is what a real start does
    // before it listens; everything below touches the port, and freeing it
    // would stop a server that is running on it.
    if (isCheckRun()) {
      await this.finishCheckRun();
    }
  }

  /** The check for a start that begins now, in place of an earlier one's. */
  private newStartCheck(): StartCheck {
    this.startCheck?.cancel();
    return (this.startCheck = new StartCheck());
  }

  /** The hooks that end a start: the application's own, then the providers'. */
  private async runStartHooks(check: StartCheck): Promise<void> {
    check.begin();
    try {
      // Call user's postServerInitialization hook
      await this.handleSyncOrAsync(this.postServerInitialization());

      // Execute bootstrap lifecycle hooks on all IBootstrap providers
      if (this.lifecycleRegistry) {
        await this.lifecycleRegistry.executeBootstrap();
      }
    } catch (error) {
      check.cancel();
      throw error;
    }
    check.end();
  }

  /**
   * Start the application without a port, and get the Node request listener
   * that answers for it: the `fallback` of `serve()`, while an application
   * moves from v4 to v5 a module at a time.
   *
   * It runs everything `listen()` runs, `postServerInitialization()` and the
   * providers' `bootstrap()` included, and rejects with the same errors. It
   * prints no banner, starts no Studio agent and, once started, handles no
   * signal: the server that calls the listener does. Without `bootstrap()` the
   * environment is `NODE_ENV`'s, `test` included, which `listen()` alone takes
   * for `development` in 4.x: under `createTestApp()` `isDevelopment()` is then
   * false. No port keeps the process running: when a provider's `bootstrap()`
   * waits for a promise that never settles, and nothing else is open, the
   * process ends with status 0 and no message (13 and Node's warning under a
   * top-level `await`).
   *
   * On SIGTERM or SIGINT during the start it waits for the start to end, runs
   * the shutdown hooks and ends the process, and this never resolves. A second
   * signal ends the process at once. A signal your own code listens for is
   * yours alone: the start goes on, and nothing is stopped.
   *
   * `serve()` runs {@link stop} by itself when it ends, after the v5
   * application's: on a signal, when its server is closed, or when it fails to
   * start. Give it this listener, not a function around it. With any other
   * server, `toNodeHandler()` included, call {@link stop} yourself.
   *
   * The application starts once: a second call returns the same listener, a
   * later `listen()` prints the banner and opens a port for it, with every
   * provider ready before the first request, and after `listen()` this returns
   * the listener of the application that is running.
   *
   * @example
   * ```typescript
   * // src/main.ts: `app` is the v5 application, `App` the v4 one
   * const v4 = new App();
   * await serve(app, { port: 3000, fallback: await v4.getRequestListener() });
   * ```
   * @public API
   */
  public getRequestListener(): Promise<RequestListener> {
    if (this.serverInstance && !this.portlessStart) return Promise.resolve(this.app);
    return (this.portlessStart ??= this.startWithoutPort());
  }

  private async startWithoutPort(): Promise<RequestListener> {
    this.stopping = undefined;
    this.isShuttingDown = false;
    this.takeEnvironment();
    const check = this.newStartCheck();

    let ended!: (how: { error?: unknown }) => void;
    const starting = new Promise<{ error?: unknown }>((resolve) => (ended = resolve));
    let stopped!: (clean: boolean | Promise<boolean>) => void;
    let signalledAt: number | undefined;
    const onSignal: StartListener = Object.assign(
      (signal: NodeJS.Signals): void => {
        const all = process.listeners(signal) as Array<Partial<StartListener>>;
        if (!all.every((listener) => listener[START_LISTENER])) {
          // Somebody else's. Gone, so that one which ends the process only when
          // it is alone, as signal-exit's does, still finds itself alone.
          process.off(signal, onSignal);
        } else if (signalledAt === undefined) {
          signalledAt = performance.now();
          stopped(this.endDuringStart(signal, starting));
          // Applications that start together end together.
          void Promise.all(all.map((listener) => listener[START_LISTENER])).then(async (clean) => {
            await written(process.stdout);
            await written(process.stderr);
            exitProcess(clean.every(Boolean) ? 0 : 1);
          });
        } else if (performance.now() - signalledAt > SIGNAL_ECHO) {
          exitProcess(128 + constants.signals[signal]);
        }
      },
      { [START_LISTENER]: new Promise<boolean>((resolve) => (stopped = resolve)) },
    );
    // First, to see a listener of once() before it is called and gone.
    for (const signal of START_SIGNALS) process.prependListener(signal, onSignal);

    try {
      await this.prepare(false, check);
      this.displayMiddlewareStartupLogs();
      await this.runStartHooks(check);
      ended({});
    } catch (error) {
      ended({ error });
      throw error;
    } finally {
      // Node hands a signal over between two turns of its event loop, and drops
      // it when nobody listens by then. One that came while the start kept the
      // thread busy is handed over within these two.
      await nextTurn();
      await nextTurn();
      // The process is ending: what called this must not open a port any more.
      if (signalledAt !== undefined) await new Promise<never>(() => undefined);
      for (const signal of START_SIGNALS) process.off(signal, onSignal);
    }
    AppExpress.startedWithoutPort.add(this);
    return Object.assign(this.app, {
      [STOP]: (signal?: NodeJS.Signals): Promise<void> => this.stop(signal),
    });
  }

  /**
   * Stop on a signal that came during the start of `getRequestListener()`, once
   * that has ended. Whether all went well: the process is about to end.
   */
  private async endDuringStart(
    signal: NodeJS.Signals,
    starting: Promise<{ error?: unknown }>,
  ): Promise<boolean> {
    // The start holds its output back, and may never come to show it.
    AppExpress.stopBuffering();
    AppExpress.flushBufferedLogs();
    this.logger.info(
      `${signal}: the application is still starting. It is stopped once it has, or after ` +
        `${this.shutdownTimeout} ms. A second signal ends the process at once.`,
      "adapter-express",
    );
    // No port is open that would keep the process running until the hooks end.
    setInterval(() => undefined, 1000);
    const late = new Promise<undefined>((resolve) => setTimeout(resolve, this.shutdownTimeout));
    const how = await Promise.race([starting, late]);

    let clean = true;
    const fail = (message: string): void => {
      clean = false;
      this.logger.error(message, "adapter-express");
    };
    if (!how) fail(`The start had not ended after ${this.shutdownTimeout} ms.`);
    else if ("error" in how) fail(`The start failed: ${messageOf(how.error)}`);
    // Those started before this one end with the process too.
    const all = new Set([this, ...AppExpress.startedWithoutPort]);
    for (const end of await Promise.allSettled([...all].map((app) => app.stop(signal)))) {
      if (end.status === "rejected") fail(`Error during shutdown: ${messageOf(end.reason)}`);
    }
    return clean;
  }

  /**
   * The environment for everything here and for Express: what `bootstrap()`
   * set, or `NODE_ENV`'s for an application started another way.
   */
  private takeEnvironment(): void {
    this.environment ||= (process.env.NODE_ENV || "development") as Env.Environment;
  }

  /**
   * Stop the application: the providers' `shutdown()`, then
   * `serverShutdown()`, then the server, if `listen()` opened one. It is what
   * a signal does after `listen()`, without ending the process, for an
   * application started with {@link getRequestListener}. The hooks run once,
   * however often it is called, and at once, also while that start still runs.
   *
   * Every hook runs and the server is closed even when a hook fails. A
   * provider's error is logged; with one from `serverShutdown()` it rejects.
   *
   * @param signal - The signal that ends the process, for the hooks.
   * @public API
   */
  public stop(signal?: NodeJS.Signals): Promise<void> {
    this.isShuttingDown = true;
    return (this.stopping ??= this.handleExit(signal).finally(() => {
      this.removeShutdownHandlers();
      this.serverInstance = null;
      this.portlessStart = undefined;
      AppExpress.startedWithoutPort.delete(this);
    }));
  }

  /**
   * Start listening on the given port.
   *
   * The port opens first, then `postServerInitialization()` runs, then the
   * providers' `bootstrap()`, and this resolves when they have ended. Requests
   * can arrive before that. For an application that must be ready first, await
   * {@link getRequestListener} before this: it runs both without a port, and
   * this then only opens it.
   *
   * Without `bootstrap()` the environment is `NODE_ENV`'s, or `development`
   * when it is not set. In 4.x it is `development` with `NODE_ENV=test` too,
   * unless {@link getRequestListener} started the application.
   *
   * @param port - The port number to listen on.
   * @param appInfo - Optional message to display the app name and version.
   * @public API
   */
  public async listen(port: number | string, appInfo?: IConsoleMessage): Promise<IWebServerPublic> {
    // Capture wall-clock start so we can report total boot duration to the
    // Studio Status page once `app.listen()` resolves with the actual port.
    const listenStartedAt = Date.now();
    // Close existing server instance if it exists
    if (this.serverInstance) {
      this.logger.warn(
        "Closing existing server instance before starting new one",
        "adapter-express",
      );
      await this.closeExistingServer();

      this.logger.info("✓ Application reloaded", "adapter-express");
    }

    // Remove old signal handlers to prevent duplicates
    this.removeShutdownHandlers();

    // Reset shutdown flag
    this.isShuttingDown = false;
    this.stopping = undefined;

    // Resolve banner configuration with environment-specific overrides
    this.displayEnvironment = this.environment || process.env.NODE_ENV || "development";
    // `test` is development here until 5.0, which follows it too: what an
    // application has behind isDevelopment() would be gone from its tests.
    if (process.env.NODE_ENV === "test") this.environment ||= "development";
    this.takeEnvironment();
    const resolvedBannerConfig = resolveBannerConfig(this.bannerConfig, this.displayEnvironment);

    // Initialize banner generator with resolved config
    this.bannerGenerator = new BannerGenerator(resolvedBannerConfig);

    this.port = typeof port === "string" ? parseInt(port, 10) : port;

    // Started already by getRequestListener(): it only needs the port.
    const started = this.portlessStart;
    const check = started ? undefined : this.newStartCheck();
    if (check) await this.prepare(true, check);
    else await started;

    // Ensure port is available (handles hot-reload scenarios)
    // This will kill the previous process if needed - safest approach for dev experience
    const portAvailable = await this.ensurePortAvailable(this.port);
    if (!portAvailable && !this.mayTakeOverPort()) {
      const holders = await this.findPortListeners(this.port);
      const heldBy =
        holders.length > 0 ? ` by process ${holders.join(", ")}` : " by another process";
      throw new FrameworkError(`Port ${this.port} is in use${heldBy}.`, "EXP4001", {
        why: `outside development the framework does not stop another process to take its port, and this is ${this.displayEnvironment}.`,
        fix: `stop that process, or start on another port: change PORT in .env, or set it in the shell when no .env file has it, for example PORT=${this.port + 1}.`,
      });
    }
    if (!portAvailable) {
      const errorMessage = `Port ${this.port} is still in use and could not be freed`;
      this.logger.error(errorMessage, "adapter-express");
      this.logger.info("💡 Try manually killing the process:", "adapter-express");
      this.logger.info(
        process.platform === "win32"
          ? `   netstat -ano | findstr :${this.port} && taskkill /F /PID <pid>`
          : `   lsof -ti:${this.port} | xargs kill -9`,
        "adapter-express",
      );
      throw new Error(errorMessage);
    }

    return new Promise<IWebServerPublic>((resolve, reject) => {
      const { app } = this;
      // Express's listen() opens the server for its `this`.
      this.serverInstance = app.listen.call(inTurns(app), this.port, async (error?: Error) => {
        // Express 5 also calls this when the port could not be opened. Nothing
        // has started then, and the "error" handler below rejects.
        if (error) return;

        // Track all connections for graceful shutdown
        // This enables force-closing connections during hot-reload
        this.serverInstance!.on("connection", (socket) => {
          this.trackConnection(socket);
        });

        // Update port with actual assigned port (important for port 0 auto-assign)
        this.port = (this.serverInstance?.address() as AddressInfo)?.port || this.port;

        // Display startup banner AFTER server starts (so we have the correct port)
        this.displayStartupBanner(appInfo);

        // Push live runtime details to the Studio Agent so the Status
        // page swaps "—" for real values. We forward the same numbers
        // `MetricsCollector` produced for the CLI banner (providers,
        // interceptors, middleware) — they come from DI metadata at
        // runtime and include framework-registered items that the
        // agent's static file scan can't see. We also forward the
        // *names* of those items so the Studio drill-down can list
        // them. No-op when Studio is disabled or when the installed
        // agent is too old to support it.
        reportStudioRuntimeInfo({
          appPort: this.port,
          globalPrefix: normalizePrefix(this.globalPrefix),
          startupMs: Date.now() - listenStartedAt,
          providerCount: this.lastApplicationMetrics?.providers,
          interceptorCount: this.lastApplicationMetrics?.interceptors,
          middlewareCount: this.lastApplicationMetrics?.middleware,
          runtimeItems: this.collectStudioRuntimeItems(),
          middlewarePreset: this.collectMiddlewarePresetInfo(),
        });

        // Re-scan routes now that `InversifyExpressServer.build()` has
        // populated the Express `_router` stack. The agent's first scan
        // happens before controllers are bound (Studio middleware ships
        // ahead of route registration so it can capture every request),
        // so without this rescan newly-added or never-bound controllers
        // never appear in the Studio Routes / Architecture views.
        // Fire-and-forget; the Studio Agent broadcasts the result over WS.
        void rescanStudioRoutes();

        // Re-capture the DI container snapshot now that all bindings are
        // registered (configureServices + InversifyExpressServer.build).
        // The initial capture runs before configureServices(), so any
        // late-registered bindings would otherwise be missing.
        refreshStudioContainer();

        // Setup signal handlers for graceful shutdown
        // Supported signals:
        // - SIGTERM: Standard termination (Kubernetes, Docker, process managers)
        // - SIGINT: User interrupt (Ctrl+C)
        // - SIGHUP: Terminal hangup
        // - SIGQUIT: Quit with core dump request
        // - SIGBREAK: Windows break signal (Ctrl+Break)
        // - SIGUSR2: Used by nodemon for restart (not on Windows)
        const shutdownSignals: Array<NodeJS.Signals> = [
          "SIGTERM",
          "SIGINT",
          "SIGHUP",
          "SIGQUIT",
          "SIGBREAK",
          ...(process.platform !== "win32" ? (["SIGUSR2"] as Array<NodeJS.Signals>) : []),
        ];

        for (const signal of shutdownSignals) {
          // Skip if handler already registered (prevents duplicates)
          if (this.shutdownHandlers.has(signal)) {
            continue;
          }

          const handler = (): void => {
            // Prevent multiple shutdown attempts
            if (this.isShuttingDown) {
              return;
            }
            this.isShuttingDown = true;

            // Emit the shutdown notice through the framework Logger so it
            // matches the standard "[ExpressoTS] … INFO [context] …" output.
            // The leading newline keeps it off the terminal's "^C" echo line.
            process.stdout.write("\n");
            this.logger.info(
              `Signal ${signal} received, initiating graceful shutdown...`,
              "adapter-express",
            );

            // Hard overall cap on the graceful shutdown. `handleExit` chains
            // several `await`s — Studio agent stop, lifecycle shutdown
            // hooks, the user's `serverShutdown`, and finally
            // `serverInstance.close`. If any of those hang (an unresponsive
            // OpenTelemetry exporter, a pending DB transaction, a slow
            // user hook, an HTTP keep-alive socket the OS hasn't reaped
            // yet), the host process otherwise sits in
            // "📡 Signal SIGINT received, initiating graceful shutdown…"
            // for minutes. Capping the whole pipeline keeps the developer
            // ergonomics tight (Ctrl+C is interactive — they want their
            // prompt back now) while still allowing fast hooks to run to
            // completion.
            const overallCap = this.shutdownTimeout + 3000;
            let forced = false;
            const overallTimer = setTimeout(() => {
              forced = true;
              console.warn(
                `⚠️  Graceful shutdown exceeded ${overallCap}ms; ` +
                  `force-exiting. If this happens routinely, look for what takes long ` +
                  `in your providers' shutdown() and in serverShutdown().`,
              );
              this.destroyAllConnections();
              exitProcess(0);
            }, overallCap);
            // Don't let the watchdog timer keep the event loop alive on
            // its own; if everything else releases the loop it's fine
            // for `process.exit(0)` to fire from `handleExit` cleanly.
            overallTimer.unref();

            this.stopping = this.handleExit(signal);
            this.stopping
              .then(() => {
                if (forced) return;
                clearTimeout(overallTimer);
                this.logger.info("Graceful shutdown completed", "adapter-express");
                // Flush stdout before exiting. Writing an empty chunk with a
                // callback guarantees the log line above is fully drained to
                // the terminal (the callback only fires after prior queued
                // writes complete), so the message can't appear after the
                // shell has already redrawn its prompt.
                process.stdout.write("", () => {
                  exitProcess(0);
                });
              })
              .catch((error) => {
                if (forced) return;
                clearTimeout(overallTimer);
                this.logger.error(`Error during shutdown: ${messageOf(error)}`, "adapter-express");
                process.stderr.write("", () => {
                  exitProcess(1);
                });
              });
          };

          // Store handler for later removal and register it
          this.shutdownHandlers.set(signal, handler);
          process.on(signal, handler);
        }

        // Setup exit handler to force-close connections immediately
        // This is a last-resort handler for when signals don't arrive or complete in time
        // (e.g., during hot-reload when the process is killed quickly)
        const exitHandler = (): void => {
          if (this.serverInstance) {
            // Synchronously destroy all connections - this is our last chance
            this.destroyAllConnections();
            // Try to close the server synchronously (won't block but releases the port faster)
            try {
              this.serverInstance.close();
            } catch {
              // Ignore errors during exit
            }
          }
        };

        // Register exit handler (only once)
        if (!this.shutdownHandlers.has("exit" as NodeJS.Signals)) {
          this.shutdownHandlers.set("exit" as NodeJS.Signals, exitHandler);
          process.once("exit", exitHandler);
        }

        try {
          if (check) await this.runStartHooks(check);

          resolve(this as IWebServerPublic);
        } catch (error) {
          this.logger.error(`Error during post-server initialization: ${error}`, "adapter-express");
          reject(error);
        }
      });
      // Also closed by the application itself, or by a test, without stop().
      this.serverInstance?.on("close", () => check?.cancel());
      this.serverInstance?.on("error", (error: NodeJS.ErrnoException) => {
        // Handle EADDRINUSE error with helpful suggestions
        if (error.code === "EADDRINUSE") {
          const port = this.port;
          const errorMessage = `Port ${port} is already in use`;
          const suggestions = [
            `Try a different port: Set PORT environment variable to another value`,
            `Find and stop the process using port ${port}`,
            process.platform === "win32"
              ? `On Windows: netstat -ano | findstr :${port}`
              : `On Linux/Mac: lsof -ti:${port} | xargs kill`,
          ];

          this.logger.error(errorMessage, "adapter-express");
          this.logger.info("💡 Suggestions:", "adapter-express");
          suggestions.forEach((suggestion) => {
            this.logger.info(`   • ${suggestion}`, "adapter-express");
          });

          reject(new Error(`${errorMessage}. ${suggestions[0]}`));
        } else {
          this.logger.error(`Error starting server: ${error.message}`, "adapter-express");
          reject(error);
        }
      });
    });
  }

  /**
   * Close existing server instance if it exists.
   * @private
   */
  private async closeExistingServer(): Promise<void> {
    if (this.serverInstance) {
      return new Promise<void>((resolve) => {
        this.serverInstance!.close(() => {
          this.serverInstance = null;
          resolve();
        });
        // Force close after timeout
        setTimeout(() => {
          if (this.serverInstance) {
            this.serverInstance = null;
            resolve();
          }
        }, 1000);
      });
    }
  }

  /**
   * Wait for a specified duration.
   * @private
   */
  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Find the processes that listen on a TCP port.
   *
   * Listeners only. A process that merely has a connection to the port,
   * such as a browser with the application open, or a client of some
   * other host's service on the same port number, is not holding it.
   *
   * Every external command runs through `execFile` with an argument array,
   * never through a shell, and the port is validated before use, so nothing
   * from the environment can be interpreted as shell syntax.
   *
   * @returns Their process ids, without this process's own.
   * @private
   */
  private async findPortListeners(port: number): Promise<Array<string>> {
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return [];
    }

    const execFileAsync = promisify(execFile);
    const ownPid = String(process.pid);

    try {
      let pids: Array<string>;

      if (process.platform === "win32") {
        // netstat prints "TCP <local> <remote> LISTENING <pid>"; match the
        // local address column exactly rather than any substring of ":port".
        const { stdout } = await execFileAsync("netstat", ["-ano"]);
        pids = stdout
          .split("\n")
          .map((line) => line.trim().split(/\s+/))
          .filter(
            (parts) =>
              parts.length >= 5 && parts[1].endsWith(`:${port}`) && parts[3] === "LISTENING",
          )
          .map((parts) => parts[parts.length - 1]);
      } else {
        // -sTCP:LISTEN keeps to sockets in the listening state; -nP skips
        // the name lookups that can make lsof slow.
        const { stdout } = await execFileAsync("lsof", [
          "-nP",
          `-iTCP:${port}`,
          "-sTCP:LISTEN",
          "-t",
        ]);
        pids = stdout.trim().split("\n");
      }

      return [...new Set(pids.filter((pid) => /^\d+$/.test(pid) && pid !== ownPid))];
    } catch {
      // Lookup failed - port might already be free, or the tool is missing
      return [];
    }
  }

  /**
   * Stop the process that listens on a port, to free it for this one.
   * Used in development only: see {@link mayTakeOverPort}. On POSIX the
   * kill itself is `process.kill`, with no external command at all.
   * @private
   */
  private async killProcessOnPort(port: number): Promise<boolean> {
    const execFileAsync = promisify(execFile);

    for (const pid of await this.findPortListeners(port)) {
      try {
        if (process.platform === "win32") {
          await execFileAsync("taskkill", ["/F", "/PID", pid]);
        } else {
          process.kill(Number(pid), "SIGKILL");
        }
        return true;
      } catch {
        // Process might have already exited
      }
    }

    return false;
  }

  /**
   * Whether this start may stop another process to take its port.
   *
   * Only in development, where the process on the port is almost always
   * the previous run of this application that a reload left behind.
   * Anywhere else the process is something the framework knows nothing
   * about, and stopping it could take down another service.
   *
   * @private
   */
  private mayTakeOverPort(): boolean {
    if (process.env.NODE_ENV === "production") {
      return false;
    }
    const environment = (this.environment || process.env.NODE_ENV || "development").toLowerCase();
    return environment === "development" || environment === "local";
  }

  /**
   * Check if the port is available by attempting to bind to it.
   * @private
   */
  private async isPortAvailable(port: number): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const testServer = net.createServer();

      testServer.once("error", () => {
        resolve(false);
      });

      testServer.once("listening", () => {
        testServer.close(() => {
          resolve(true);
        });
      });

      testServer.listen(port);
    });
  }

  /**
   * Ensure the port is available. In development, the process that
   * listens on it is stopped if needed, which is what a hot reload that
   * left the previous run behind calls for. Outside development nothing
   * is stopped: the port is either free or it is not.
   * @private
   */
  private async ensurePortAvailable(port: number): Promise<boolean> {
    // First, check if port is already available
    if (await this.isPortAvailable(port)) {
      return true;
    }

    if (!this.mayTakeOverPort()) {
      return false;
    }

    // Try to kill the process on the port
    let killed = await this.killProcessOnPort(port);

    if (killed) {
      // Wait a moment for the port to be released
      await this.delay(500);
    }

    // Retry multiple times to check if port is now available
    // Hot reload scenarios may need more time for the old process to shut down
    for (let attempt = 1; attempt <= this.portRetryAttempts; attempt++) {
      if (await this.isPortAvailable(port)) {
        return true;
      }

      // Try to kill again if still not available (process might be slow to release)
      if (attempt % 3 === 0) {
        killed = await this.killProcessOnPort(port);
        if (killed) {
          await this.delay(300);
        }
      }

      if (attempt < this.portRetryAttempts) {
        await this.delay(this.portRetryDelay);
      }
    }

    return false;
  }

  /**
   * Remove existing shutdown signal handlers to prevent duplicates.
   * @private
   */
  private removeShutdownHandlers(): void {
    this.shutdownHandlers.forEach((handler, signal) => {
      // Handle "exit" event specially (it's not a signal but we track it the same way)
      if (signal === ("exit" as NodeJS.Signals)) {
        process.removeListener("exit", handler);
      } else {
        process.removeListener(signal, handler);
      }
    });
    this.shutdownHandlers.clear();
    // Also clear any tracked connections from previous runs
    this.activeConnections.clear();
  }

  /**
   * Sets the global route prefix for the application.
   * @method setGlobalRoutePrefix
   * @param {string} prefix - The prefix to use for all routes.
   * @public API
   */
  public async setGlobalRoutePrefix(prefix: string): Promise<void> {
    this.globalPrefix = prefix;
  }

  /**
   * Configures the application's view engine based on the provided configuration options.
   */
  private async configEngine(): Promise<void> {
    if (this.renderOptions.engine) {
      switch (this.renderOptions.engine) {
        case RenderEngine.Engine.HBS:
          await setEngineHandlebars(
            this.app,
            this.renderOptions.options as RenderEngine.HandlebarsOptions,
          );
          break;
        case RenderEngine.Engine.EJS:
          await setEngineEjs(this.app, this.renderOptions.options as RenderEngine.EjsOptions);
          break;
        case RenderEngine.Engine.PUG:
          await setEnginePug(this.app, this.renderOptions.options as RenderEngine.PugOptions);
          break;
        default:
          throw new Error("Unsupported engine type!");
      }
    }
  }

  /**
   * Configures the application's view engine based on the provided configuration options.
   * @method setEngine
   * @template T - A generic type extending from RenderTemplateOptions.
   *
   * @param {Engine} engine - The view engine to set
   * @param {EngineOptions} [options] - The configuration options for the view engine
   * @public API
   */
  /**
   * Configure the startup banner display.
   * Can be called in configureServices() or globalConfiguration().
   *
   * @param config - Banner configuration options
   * @example
   * ```typescript
   * export class App extends AppExpress {
   *   configureServices(): void {
   *     this.setBanner({
   *       style: "full",
   *       showMetrics: true,
   *       showFeatures: true,
   *       showConfig: true,
   *       showPerformance: true,
   *       showResources: true,
   *       // Environment-specific overrides
   *       environment: {
   *         production: {
   *           style: "compact",
   *           showConfig: false,
   *           showResources: false,
   *         },
   *       },
   *     });
   *   }
   * }
   * ```
   * @public API
   */
  public setBanner(config: BannerConfig): void {
    this.bannerConfig = config;
  }

  /**
   * Name the proxies in front of the application, so that `req.ip` is the
   * client's address and not the proxy's. A rate limit counts by it, and
   * without it all clients behind one proxy share one limit.
   *
   * Call it in `globalConfiguration()` or `configureServices()`. It takes what
   * the `trustProxy` option of v5's `serve()` takes, and `req.ip` is the
   * address v5 gives: `X-Forwarded-For` is read from its right end, past those
   * proxies and no further, so a client cannot choose its address by sending
   * the header. Without the call `req.ip` stays the address of the socket.
   *
   * It sets Express's `trust proxy`, so `req.protocol` and `req.hostname`
   * follow `X-Forwarded-Proto` and `X-Forwarded-Host` of a trusted proxy too.
   * Express takes these as they arrive: let the proxy overwrite or remove both.
   *
   * @param value - How many proxies there are (`1` behind one load balancer),
   * or all their addresses and ranges. `false`, `0` and `[]`: there is none.
   * @throws FrameworkError EXP4006 for a value that would let strangers choose
   * their address (`true`, a range wider than a private network), or is none.
   * @example
   * ```typescript
   * export class App extends AppExpress {
   *   globalConfiguration(): void {
   *     this.setTrustProxy(1); // or ["10.0.0.0/8"]
   *   }
   * }
   * ```
   * @public API
   */
  public setTrustProxy(value: false | number | ReadonlyArray<string>): void {
    checkTrustProxy(this.constructor.name, value);
    // A copy: what is added to the array later was not checked.
    this[TRUST_PROXY] = value = typeof value === "object" ? [...value] : value;
    // Called after the start, it counts from here on.
    if (this.app) applyTrustProxy(this.app, value);
  }

  /**
   * Configure ExpressoTS Studio integration.
   * When enabled and @expressots/studio-agent is installed, automatically
   * instruments the application for request recording and real-time monitoring.
   *
   * By default, Studio is auto-enabled in development if the package is installed.
   * Use this method to customize behavior or enable in production.
   *
   * Call it in `globalConfiguration()`. The agent starts before
   * `configureServices()` runs, so settings made there are ignored.
   *
   * @param config - Studio configuration options
   * @example
   * ```typescript
   * export class App extends AppExpress {
   *   globalConfiguration(): void {
   *     this.setStudio({
   *       enabled: true,    // Force enable (default: auto in dev)
   *       port: 3334,       // WebSocket port for UI connection
   *       serviceName: 'my-app', // Service name for tracing
   *     });
   *   }
   * }
   * ```
   * @public API
   */
  public setStudio(config: {
    enabled?: boolean;
    port?: number;
    dbPath?: string;
    serviceName?: string;
  }): void {
    this.studioConfig = config;
  }

  /**
   * Check if ExpressoTS Studio is currently enabled.
   * @returns Boolean indicating if Studio Agent is running.
   * @public API
   */
  public isStudioEnabled(): boolean {
    return isStudioEnabled();
  }

  /**
   * Configure a view engine for server-side rendering.
   *
   * @deprecated Use `this.Middleware.render()` instead. Will be removed in v5.0.0.
   *
   * @example Migration
   * ```typescript
   * // Before (deprecated)
   * this.setEngine(RenderEngine.Engine.EJS, { viewsDir: 'views' });
   *
   * // After (recommended)
   * this.Middleware.render({ engine: 'ejs', viewsDir: 'views' });
   *
   * // Or with auto-detection
   * this.Middleware.render();
   * ```
   *
   * @param engine - The view engine to set
   * @param options - The configuration options for the view engine
   * @public API
   */
  public async setEngine<T extends RenderEngine.EngineOptions>(
    engine: RenderEngine.Engine,
    options?: T,
  ): Promise<void> {
    this.logger.warn(
      "setEngine() is deprecated. Use this.Middleware.render() instead. Will be removed in v5.0.0.",
      "adapter-express",
    );

    try {
      // Bridge to new render system
      const engineMap: Record<string, string> = {
        ejs: "ejs",
        pug: "pug",
        hbs: "hbs",
      };

      const engineName = engineMap[engine] || engine;

      // Try to use the new render system
      await (this.Middleware as Middleware).render({
        engine: engineName as "ejs" | "pug" | "hbs",
        viewsDir: options?.viewsDir,
        partialsDir: (options as RenderEngine.HandlebarsOptions)?.partialsDir,
      });
    } catch {
      // Fallback to old system if new system fails
      if (options) {
        this.renderOptions = { engine, options };
      } else {
        this.renderOptions = { engine };
      }
    }
  }

  /**
   * Verifies if the current environment is development.
   * @returns A boolean value indicating whether the current environment is development or not.
   * @public API
   */
  public async isDevelopment(): Promise<boolean> {
    // Check Express app environment first (most reliable)
    if (this.app) {
      return this.app.get("env") === "development";
    }

    // Fallback to this.environment (set by bootstrap())
    if (this.environment) {
      return this.environment === "development";
    }

    // Fallback to process.env.NODE_ENV
    if (process.env.NODE_ENV) {
      return process.env.NODE_ENV === "development";
    }

    // Default to false if nothing is set
    return false;
  }

  /** Why there is no HTTP server to give, logged as it is reported. */
  private noServer(): Error {
    const message = this.portlessStart
      ? "This application has no HTTP server: getRequestListener() opens no port. " +
        "Use the server that serve() returns."
      : "Server instance not initialized yet";
    this.logger.error(message, "adapter-express");
    return new Error(message);
  }

  /**
   * Get the underlying HTTP server. (default: Express.js)
   * @returns The underlying HTTP server after initialization.
   * @public API
   */
  public async getHttpServer(): Promise<HTTPServer> {
    if (!this.serverInstance) {
      throw this.noServer();
    }

    return Promise.resolve(this.serverInstance);
  }

  /**
   * Get the port the server is listening on.
   * Useful for dynamic port assignment (port: 0) in testing scenarios.
   * @returns The actual port number the server is bound to.
   * @public API
   */
  public async getPort(): Promise<number> {
    if (!this.serverInstance) {
      throw this.noServer();
    }

    const address = this.serverInstance.address();
    if (address && typeof address === "object" && "port" in address) {
      return Promise.resolve(address.port);
    }

    throw new Error("Unable to determine server port");
  }

  /**
   * The controller classes this application serves: those its modules
   * list, or every loaded one when it asked for `"discovered"`. What is
   * printed and reported about the application is about these, so it
   * agrees with the routes that exist.
   */
  private servedControllers(): ReturnType<typeof getControllersFromMetadata> {
    const discovered = getControllersFromMetadata();
    if (this.controllerSource === "discovered") return discovered;
    return discovered.filter((target) =>
      this.listedControllers.has(target as unknown as NewableFunction),
    );
  }

  /**
   * Detect API versions from @Version() decorators on controllers.
   * @returns Array of unique API versions (e.g., ["v1", "v2"])
   * @private
   */
  private detectApiVersions(): Array<string> {
    try {
      const controllers = this.servedControllers();
      const versions = new Set<string>();

      controllers.forEach((controllerTarget) => {
        // Cast DecoratorTarget to NewableFunction for metadata access
        const controllerConstructor = controllerTarget as unknown as NewableFunction;

        // Check controller-level version
        const controllerMetadata = getControllerMetadata(controllerConstructor);
        if (controllerMetadata?.version) {
          const version = String(controllerMetadata.version);
          // Normalize version format (ensure "v" prefix)
          const normalizedVersion = version.startsWith("v") ? version : `v${version}`;
          versions.add(normalizedVersion);
        }

        // Check method-level versions
        const methodMetadata = getControllerMethodMetadata(controllerConstructor);
        if (methodMetadata) {
          methodMetadata.forEach((method) => {
            if (method.version) {
              const version = String(method.version);
              const normalizedVersion = version.startsWith("v") ? version : `v${version}`;
              versions.add(normalizedVersion);
            }
          });
        }
      });

      return Array.from(versions).sort();
    } catch (error) {
      // If metadata not available, return empty array
      return [];
    }
  }

  /**
   * Harvest provider + interceptor *names* from DI metadata so the
   * Studio Status page can drill down into the items behind the
   * "Providers" / "Interceptors" counters.
   *
   * Reads the same metadata that {@link MetricsCollector} uses for the
   * CLI banner — so what shows up here is the source of truth, not the
   * agent's static file scan (which can't see framework-registered
   * items like `Logger` or `LifecycleRegistry`).
   *
   * Returns `undefined` instead of an empty object so {@link
   * reportStudioRuntimeInfo} can skip forwarding when nothing was
   * harvested (keeps the WS payload small).
   */
  private collectStudioRuntimeItems():
    | {
        providers: Array<{ name: string; source: string }>;
        interceptors: Array<{
          name: string;
          priority?: number;
          source: string;
        }>;
        middleware?: Array<{
          name: string;
          category: string;
          type: "built-in" | "custom";
          order: number;
          path?: string;
        }>;
        middlewareBindings?: Array<{
          middlewareName: string;
          scope: "controller" | "route";
          controllerName: string;
          controllerMethod?: string;
          httpMethod?: string;
          routePath?: string;
        }>;
        routeSchemas?: Array<{
          controllerName: string;
          controllerMethod?: string;
          httpMethod?: string;
          routePath?: string;
          bodyDto?: string;
          bodySample?: Record<string, unknown>;
          bodySchema?: Record<string, unknown>;
        }>;
      }
    | undefined {
    try {
      const providerMetadata =
        (Reflect.getMetadata(PROVIDE_METADATA_KEY, Reflect) as
          Array<{ implementationType?: { name?: string } }> | undefined) || [];

      const providers: Array<{ name: string; source: string }> = [];
      for (const entry of providerMetadata) {
        const name = entry?.implementationType?.name;
        if (typeof name === "string" && name.length > 0) {
          providers.push({ name, source: "provide" });
        }
      }

      const interceptorMetadata =
        (Reflect.getMetadata(INTERCEPTOR_METADATA_KEY.interceptor, Reflect) as
          Array<{ interceptor?: { name?: string }; priority?: number }> | undefined) || [];

      const interceptors: Array<{
        name: string;
        priority?: number;
        source: string;
      }> = [];
      for (const entry of interceptorMetadata) {
        const name = entry?.interceptor?.name;
        if (typeof name === "string" && name.length > 0) {
          interceptors.push({
            name,
            priority: entry?.priority,
            source: "metadata",
          });
        }
      }

      const middleware = this.collectMiddlewarePipelineItems();
      const middlewareBindings = this.collectMiddlewareBindings();
      const routeSchemas = this.collectRouteSchemas();

      if (
        providers.length === 0 &&
        interceptors.length === 0 &&
        !middleware &&
        !middlewareBindings &&
        !routeSchemas
      ) {
        return undefined;
      }

      return { providers, interceptors, middleware, middlewareBindings, routeSchemas };
    } catch {
      return undefined;
    }
  }

  /**
   * Harvest controller- and route-scoped middleware bindings from
   * Reflect metadata. Each entry describes a single edge the Studio
   * architecture map should draw, e.g. "AuthMiddleware → UserController
   * (route POST /users/:id)".
   *
   * The middleware values stored on `ControllerMetadata.middleware` are
   * a polymorphic union (class, function, registered name, conditional
   * config, …). We normalise each to a display name; entries we can't
   * name (anonymous arrow functions, plain object configs without a
   * `name` field) are omitted. The agent's static scan picks up the
   * remaining named cases via decorator parsing — between the two
   * sources Studio sees a complete graph for the common patterns.
   */
  private collectMiddlewareBindings():
    | Array<{
        middlewareName: string;
        scope: "controller" | "route";
        controllerName: string;
        controllerMethod?: string;
        httpMethod?: string;
        routePath?: string;
      }>
    | undefined {
    try {
      const controllers = this.servedControllers();
      if (!controllers || controllers.length === 0) return undefined;

      const out: Array<{
        middlewareName: string;
        scope: "controller" | "route";
        controllerName: string;
        controllerMethod?: string;
        httpMethod?: string;
        routePath?: string;
      }> = [];

      const nameOf = (value: unknown): string | null => {
        if (value == null) return null;
        if (typeof value === "string") return value;
        if (typeof value === "symbol") {
          const desc = value.description;
          return desc && desc.length > 0 ? desc : null;
        }
        if (typeof value === "function") {
          const fnName = (value as { name?: string }).name;
          return typeof fnName === "string" && fnName.length > 0 ? fnName : null;
        }
        if (typeof value === "object") {
          const candidate = (value as { name?: unknown }).name;
          if (typeof candidate === "string" && candidate.length > 0) {
            return candidate;
          }
          const ctorName = (value as { constructor?: { name?: string } }).constructor?.name;
          if (typeof ctorName === "string" && ctorName.length > 0 && ctorName !== "Object") {
            return ctorName;
          }
        }
        return null;
      };

      for (const controllerTarget of controllers) {
        const controllerCtor = controllerTarget as unknown as NewableFunction;
        const controllerName = (controllerCtor as { name?: string }).name;
        if (typeof controllerName !== "string" || controllerName.length === 0) {
          continue;
        }

        const ctrlMeta = getControllerMetadata(controllerCtor);
        if (ctrlMeta?.middleware && Array.isArray(ctrlMeta.middleware)) {
          for (const mw of ctrlMeta.middleware) {
            const middlewareName = nameOf(mw);
            if (!middlewareName) continue;
            out.push({
              middlewareName,
              scope: "controller",
              controllerName,
            });
          }
        }

        const methodMeta = getControllerMethodMetadata(controllerCtor);
        if (Array.isArray(methodMeta)) {
          const basePath = ctrlMeta?.path ?? "";
          for (const route of methodMeta) {
            if (!route?.middleware || !Array.isArray(route.middleware)) continue;
            const httpMethod =
              typeof route.method === "string" ? route.method.toUpperCase() : undefined;
            const fullPath = this.joinRoutePath(basePath, route.path);
            for (const mw of route.middleware) {
              const middlewareName = nameOf(mw);
              if (!middlewareName) continue;
              out.push({
                middlewareName,
                scope: "route",
                controllerName,
                controllerMethod: typeof route.key === "string" ? route.key : undefined,
                httpMethod,
                routePath: fullPath,
              });
            }
          }
        }
      }

      return out.length > 0 ? out : undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * Harvest per-route request-body schemas from runtime validation
   * metadata. The validated decorators (`@body(Schema)`, `@validatedBody`,
   * `@Validate`) store the actual schema object under
   * `METADATA_KEY.validationSchema`; this is the only place a Zod /
   * class-validator / Yup schema exists at all (the Studio agent's static
   * source scanner can't read it). For each body-source schema we convert
   * to JSON Schema via the framework's `schemaToJsonSchema()` and derive a
   * sample body, forwarding both to the agent so the API client's auto-fill
   * works for schematised DTOs, not just plain typed `@body()` params.
   */
  private collectRouteSchemas():
    | Array<{
        controllerName: string;
        controllerMethod?: string;
        httpMethod?: string;
        routePath?: string;
        bodyDto?: string;
        bodySample?: Record<string, unknown>;
        bodySchema?: Record<string, unknown>;
      }>
    | undefined {
    try {
      const controllers = this.servedControllers();
      if (!controllers || controllers.length === 0) return undefined;

      const out: Array<{
        controllerName: string;
        controllerMethod?: string;
        httpMethod?: string;
        routePath?: string;
        bodyDto?: string;
        bodySample?: Record<string, unknown>;
        bodySchema?: Record<string, unknown>;
      }> = [];

      for (const controllerTarget of controllers) {
        const controllerCtor = controllerTarget as unknown as NewableFunction;
        const controllerName = (controllerCtor as { name?: string }).name;
        if (typeof controllerName !== "string" || controllerName.length === 0) {
          continue;
        }

        const ctrlMeta = getControllerMetadata(controllerCtor);
        const basePath = ctrlMeta?.path ?? "";
        const methodMeta = getControllerMethodMetadata(controllerCtor);
        if (!Array.isArray(methodMeta)) continue;

        for (const route of methodMeta) {
          const methodKey = typeof route.key === "string" ? route.key : undefined;
          if (!methodKey) continue;

          const validation = getValidationMetadata(controllerCtor, methodKey);
          if (!Array.isArray(validation) || validation.length === 0) continue;

          // Whole-body schema only (a `paramName` means a single sub-field
          // was validated, not the request body shape).
          const bodyEntry = validation.find(
            (v) => v?.source === "body" && !v?.paramName && v?.schema,
          );
          if (!bodyEntry?.schema) continue;

          const bodySchema = schemaToJsonSchema(bodyEntry.schema) ?? undefined;
          if (!bodySchema) continue;

          const sample = this.jsonSchemaToSample(bodySchema);
          const bodySample =
            sample && typeof sample === "object" && !Array.isArray(sample)
              ? (sample as Record<string, unknown>)
              : undefined;

          out.push({
            controllerName,
            controllerMethod: methodKey,
            httpMethod: typeof route.method === "string" ? route.method.toUpperCase() : undefined,
            routePath: this.joinRoutePath(basePath, route.path),
            bodyDto: this.schemaDisplayName(bodyEntry.schema),
            bodySample,
            bodySchema,
          });
        }
      }

      return out.length > 0 ? out : undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * Best-effort display name for a validation schema. Class-based schemas
   * (class-validator DTOs) carry a constructor name; structural schemas
   * (Zod objects) don't, so we return `undefined` and let the sample/schema
   * speak for itself.
   */
  private schemaDisplayName(schema: unknown): string | undefined {
    if (typeof schema === "function") {
      const name = (schema as { name?: string }).name;
      return typeof name === "string" && name.length > 0 ? name : undefined;
    }
    return undefined;
  }

  /**
   * Derive a representative sample value from a JSON Schema. Depth-limited
   * so recursive/huge schemas can't blow the stack, and falls back to
   * `null` for shapes it can't interpret (keeps the emitted JSON parseable).
   */
  private jsonSchemaToSample(schema: Record<string, unknown>, depth = 0): unknown {
    if (!schema || typeof schema !== "object") return null;
    if (depth > 4) return null;

    const enumVals = (schema as { enum?: Array<unknown> }).enum;
    if (Array.isArray(enumVals) && enumVals.length > 0) return enumVals[0];
    if ("const" in schema) return (schema as { const?: unknown }).const;
    if ("default" in schema) return (schema as { default?: unknown }).default;

    const rawType = (schema as { type?: unknown }).type;
    const type = Array.isArray(rawType) ? rawType[0] : rawType;

    switch (type) {
      case "object": {
        const props = (
          schema as {
            properties?: Record<string, Record<string, unknown>>;
          }
        ).properties;
        const out: Record<string, unknown> = {};
        if (props) {
          for (const [key, propSchema] of Object.entries(props)) {
            out[key] = this.jsonSchemaToSample(propSchema, depth + 1);
          }
        }
        return out;
      }
      case "array": {
        const items = (schema as { items?: Record<string, unknown> }).items;
        if (items && depth < 3) return [this.jsonSchemaToSample(items, depth + 1)];
        return [];
      }
      case "string": {
        const format = (schema as { format?: string }).format;
        if (format === "email") return "user@example.com";
        if (format === "uri" || format === "url") return "https://example.com";
        if (format === "uuid") return "00000000-0000-0000-0000-000000000000";
        if (format === "date-time") return new Date(0).toISOString();
        return "";
      }
      case "integer":
      case "number":
        return 0;
      case "boolean":
        return false;
      case "null":
        return null;
      default: {
        // Composed schemas (allOf/anyOf/oneOf) — sample the first variant.
        for (const key of ["allOf", "anyOf", "oneOf"] as const) {
          const variants = (schema as Record<string, unknown>)[key];
          if (Array.isArray(variants) && variants.length > 0) {
            return this.jsonSchemaToSample(variants[0] as Record<string, unknown>, depth + 1);
          }
        }
        return null;
      }
    }
  }

  /**
   * Combine a controller's base path with a route path, normalising
   * leading/trailing slashes. Mirrors the simpler logic Studio uses to
   * build `RouteInfo.path` so the bindings line up with route entries.
   */
  private joinRoutePath(basePath: string, routePath: string | undefined): string {
    const base = basePath?.startsWith("/") ? basePath : `/${basePath ?? ""}`;
    if (!routePath || routePath === "/" || routePath === "") return base || "/";
    const tail = routePath.startsWith("/") ? routePath : `/${routePath}`;
    return (base + tail).replace(/\/+/g, "/");
  }

  /**
   * Collect the ordered middleware pipeline from the Middleware service
   * for forwarding to Studio. Uses feature-detection so older core
   * versions that lack `getPipelineInfo()` won't break.
   */
  private collectMiddlewarePipelineItems():
    | Array<{
        name: string;
        category: string;
        type: "built-in" | "custom";
        order: number;
        path?: string;
      }>
    | undefined {
    try {
      const mw = this.Middleware as Middleware;
      const getPipelineInfo = (
        mw as unknown as {
          getPipelineInfo?: () => {
            entries: Array<{
              name: string;
              category: string;
              type: "built-in" | "custom";
              order: number;
              path: string;
            }>;
          };
        }
      ).getPipelineInfo;

      if (typeof getPipelineInfo !== "function") return undefined;

      const info = getPipelineInfo.call(mw);
      if (!info || !info.entries || info.entries.length === 0) return undefined;

      return info.entries.map((e) => ({
        name: e.name,
        category: e.category,
        type: e.type,
        order: e.order,
        path: e.path !== "Global" ? e.path : undefined,
      }));
    } catch {
      return undefined;
    }
  }

  /**
   * Build the middleware preset info snapshot for Studio. Reads the
   * last applied preset from the Middleware service and transforms it
   * into the shape Studio expects.
   */
  private collectMiddlewarePresetInfo():
    | {
        name: string;
        hasOverrides: boolean;
        parse?: {
          json?: { limit?: string };
          urlencoded?: { limit?: string; extended?: boolean };
          cookies?: boolean;
        };
        security?: {
          tier?: string;
          helmet?: boolean;
          cors?: {
            origin?: boolean | string;
            credentials?: boolean;
            methods?: Array<string>;
            allowedHeaders?: Array<string>;
          };
          rateLimit?: { windowMs?: number; max?: number } | false;
        };
        compress?: { enabled: boolean; level?: number };
        logger?: { enabled: boolean; implementation?: string };
      }
    | undefined {
    try {
      const mw = this.Middleware as Middleware;
      const getPreset = (
        mw as unknown as {
          getLastAppliedPreset?: () => {
            name: string;
            hasOverrides: boolean;
            config: Record<string, unknown>;
          } | null;
        }
      ).getLastAppliedPreset;
      if (typeof getPreset !== "function") return undefined;

      const preset = getPreset.call(mw);
      if (!preset) return undefined;

      const cfg = preset.config as {
        parse?:
          | boolean
          | {
              json?: boolean | { limit?: string };
              urlencoded?: boolean | { limit?: string; extended?: boolean };
              cookies?: boolean | object;
            };
        security?:
          | string
          | {
              headers?: string | boolean | object;
              cors?:
                | boolean
                | {
                    origin?: boolean | string;
                    credentials?: boolean;
                    methods?: Array<string>;
                    allowedHeaders?: Array<string>;
                  };
              rateLimit?: boolean | { windowMs?: number; max?: number };
            };
        compress?: boolean | { level?: number; implementation?: string };
        logger?: boolean | { implementation?: string; disableInTest?: boolean };
      };

      const parse =
        cfg.parse && typeof cfg.parse === "object"
          ? {
              json:
                cfg.parse.json && typeof cfg.parse.json === "object"
                  ? { limit: cfg.parse.json.limit }
                  : undefined,
              urlencoded:
                cfg.parse.urlencoded && typeof cfg.parse.urlencoded === "object"
                  ? {
                      limit: cfg.parse.urlencoded.limit,
                      extended: cfg.parse.urlencoded.extended,
                    }
                  : undefined,
              cookies: !!cfg.parse.cookies,
            }
          : cfg.parse
            ? { json: { limit: "100kb" }, cookies: false }
            : undefined;

      let security:
        | {
            tier?: string;
            helmet?: boolean;
            cors?: {
              origin?: boolean | string;
              credentials?: boolean;
              methods?: Array<string>;
              allowedHeaders?: Array<string>;
            };
            rateLimit?: { windowMs?: number; max?: number } | false;
          }
        | undefined;

      if (typeof cfg.security === "string") {
        security = resolveSecurityTierForStudio(cfg.security);
      } else if (cfg.security && typeof cfg.security === "object") {
        const sec = cfg.security;
        security = {
          helmet: sec.headers !== false,
          cors:
            sec.cors && typeof sec.cors === "object"
              ? sec.cors
              : sec.cors !== false
                ? { origin: true }
                : undefined,
          rateLimit:
            sec.rateLimit && typeof sec.rateLimit === "object"
              ? sec.rateLimit
              : sec.rateLimit
                ? { windowMs: 60000, max: 100 }
                : false,
        };
      }

      const compress = cfg.compress
        ? {
            enabled: true,
            level: typeof cfg.compress === "object" ? cfg.compress.level : undefined,
          }
        : { enabled: false };

      const logger = cfg.logger
        ? {
            enabled: true,
            implementation: typeof cfg.logger === "object" ? cfg.logger.implementation : "auto",
          }
        : { enabled: false };

      return {
        name: preset.name,
        hasOverrides: preset.hasOverrides,
        parse,
        security,
        compress,
        logger,
      };
    } catch {
      return undefined;
    }
  }

  /**
   * Display middleware startup logs after the banner.
   *
   * Warnings (e.g. missing optional packages like `compression`) are always surfaced
   * so the developer can act on them. Informational entries (e.g. "Security
   * configured", "Applied preset: api") are demoted to `debug` since the
   * dashboard already shows the active middleware count; set `LOG_LEVEL=DEBUG`
   * to see the full breakdown.
   * @private
   */
  private displayMiddlewareStartupLogs(): void {
    const isDev = this.environment === "development";
    if (!isDev) return;

    const startupLogs = (this.Middleware as Middleware).getStartupLogs();
    if (startupLogs.length === 0) return;

    startupLogs.forEach((log) => {
      if (log.type === "warn") {
        this.logger.warn(log.message, "middleware");
      } else {
        this.logger.withContext("middleware").debug(log.message);
      }
    });

    (this.Middleware as Middleware).clearStartupLogs();
  }

  /**
   * Count what the application is made of: controllers, routes, providers
   * and the features that are switched on.
   * @param detectedApiVersions - API versions found on the controllers.
   */
  private collectApplicationMetrics(
    detectedApiVersions: Array<string>,
  ): ReturnType<typeof MetricsCollector.collect> {
    return MetricsCollector.collect(this.appContainer.Container, {
      getControllersFromMetadata: () => this.servedControllers(),
      getControllersFromContainer: () =>
        getControllersFromContainer(this.appContainer.Container, false),
      getControllerMethodMetadata: (constructor: NewableFunction) =>
        getControllerMethodMetadata(constructor),
      getMiddlewareCount: () => (this.Middleware as Middleware).getMiddlewarePipeline().length,
      hasContentNegotiation: () => !!(this.Middleware as Middleware).getContentNegotiationService(),
      hasSmartValidation: () => !!(this.Middleware as Middleware).getValidationConfig(),
      hasAuthorization: () => this.appContainer.Container.isBound("IGuardCache"),
      hasExceptionFilters: () => !!(this.Middleware as Middleware).getErrorHandler(),
      hasApiVersioning: () => detectedApiVersions.length > 0,
      hasGlobalRoutePrefix: () => !!this.globalPrefix && this.globalPrefix !== "/",
      hasErrorHandler: () => !!(this.Middleware as Middleware).getErrorHandler(),
      hasRequestLogging: () => {
        // Check if any request logging middleware is in the pipeline
        const pipeline = (this.Middleware as Middleware).getPipelineInfo();
        return pipeline.entries.some(
          (e) => e.category === "logging" || e.name.toLowerCase().includes("logging"),
        );
      },
    });
  }

  /**
   * End a check run. The application got as far as it would before
   * listening, so say so and exit without opening a port.
   */
  private finishCheckRun(): Promise<never> {
    const { metrics } = this.collectApplicationMetrics(this.detectApiVersions());
    reportCheckResult({
      ok: true,
      controllers: metrics.controllers,
      routes: metrics.routes,
      providers: metrics.providers,
      durationMs: Math.round(process.uptime() * 1000),
    });
    const count = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? "" : "s"}`;
    this.logger.info(
      `Check passed: ${count(metrics.controllers, "controller")}, ${count(metrics.routes, "route")} and ${count(metrics.providers, "provider")} resolved. No port was opened.`,
      "check",
    );
    // Exit once that line is written: a pipe may still be holding it. The
    // promise never settles, so the caller starts nothing else meanwhile.
    return new Promise<never>(() => {
      process.stdout.write("", () => exitProcess(0));
    });
  }

  /**
   * Display startup banner with application metrics.
   * @param appInfo - Application info
   * @private
   */
  private displayStartupBanner(appInfo?: IConsoleMessage): void {
    if (!this.bannerGenerator) {
      // Fallback to old console message if banner generator not initialized
      this.console.messageServer(this.port, this.displayEnvironment, appInfo);
      // Log CI detection after banner, before middleware logs
      this.displayCIDetectionLogs(appInfo);
      // Still display middleware startup logs even in fallback mode
      this.displayMiddlewareStartupLogs();
      return;
    }

    try {
      // Detect API versions from controllers (if not already provided)
      // Use type assertion since apiVersions might not be in the type definition yet
      type AppInfoWithVersions = IConsoleMessage & { apiVersions?: Array<string> };
      let finalAppInfo: AppInfoWithVersions | undefined = appInfo as AppInfoWithVersions;

      if (!finalAppInfo?.apiVersions || finalAppInfo.apiVersions.length === 0) {
        const apiVersions = this.detectApiVersions();
        if (apiVersions.length > 0) {
          finalAppInfo = {
            ...appInfo,
            appName: appInfo?.appName || "App",
            appVersion: appInfo?.appVersion || "not provided",
            apiVersions,
          };
        }
      }

      // Detect API versions from controllers
      const detectedApiVersions = finalAppInfo?.apiVersions || [];

      // Collect metrics. Cache the result on the instance so the Studio
      // integration can forward the *runtime* counts (providers /
      // interceptors / middleware) to the agent — those values come from
      // DI metadata and registries, which our static file scanner can't
      // see, so without this the Studio Status page would disagree with
      // the CLI banner.
      const { metrics, features } = this.collectApplicationMetrics(detectedApiVersions);

      // Persist the metrics so `reportStudioRuntimeInfo` (called from the
      // listen callback) can forward live provider/interceptor counts.
      this.lastApplicationMetrics = metrics;

      // Discover providers for introspection
      this.Provider.discover();

      // Get middleware and provider views for banner
      const middlewareView = (this.Middleware as Middleware).getFormattedView();
      const providerView = this.Provider.getFormattedView();

      // Prepare banner data with extended info
      const bannerData: BannerData = {
        appInfo: finalAppInfo,
        metrics,
        features,
        middlewareView,
        providerView,
      };

      // Display banner
      this.bannerGenerator.display(
        this.port,
        this.displayEnvironment,
        finalAppInfo,
        metrics,
        features,
        {
          Prefix: this.globalPrefix || "/",
          "Node Version": process.version,
          Platform: process.platform,
        },
        bannerData,
      );

      // Log CI detection after banner, before middleware logs
      this.displayCIDetectionLogs(appInfo);

      // Automatically display middleware startup logs after banner (transparent to user)
      this.displayMiddlewareStartupLogs();
    } catch (error) {
      // Fallback to old console message on error
      this.logger.warn(
        "Failed to display startup banner, using fallback",
        "adapter-express",
        error,
      );
      this.console.messageServer(this.port, this.displayEnvironment, appInfo);
      // Log CI detection after banner, before middleware logs
      this.displayCIDetectionLogs(appInfo);
      // Still display middleware startup logs even in fallback mode
      this.displayMiddlewareStartupLogs();
    }
  }

  /**
   * Display CI detection logs after the banner but before middleware logs.
   * @param appInfo - Application info containing CI detection data
   * @private
   */
  private displayCIDetectionLogs(appInfo?: IConsoleMessage): void {
    if (appInfo?.ciDetection?.detected) {
      this.logger.info(`🔍 CI environment detected: ${appInfo.ciDetection.platform}`, "bootstrap");
      this.logger.info(`✅ Skipping .env file loading (using process.env)`, "bootstrap");
    }
  }
}

/**
 * Resolve a named security tier string into the display-friendly shape
 * expected by the Studio Middleware card. Mirrors the defaults applied
 * by `Middleware.getSecurityPreset()` in `@expressots/core`.
 */
function resolveSecurityTierForStudio(tier: string): {
  tier: string;
  helmet: boolean;
  cors?: {
    origin?: boolean | string;
    credentials?: boolean;
    methods?: Array<string>;
    allowedHeaders?: Array<string>;
  };
  rateLimit?: { windowMs?: number; max?: number } | false;
} {
  switch (tier) {
    case "api":
      return {
        tier,
        helmet: true,
        cors: {
          origin: true,
          methods: ["GET", "POST", "PUT", "DELETE", "PATCH"],
          allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
        },
        rateLimit: { windowMs: 60000, max: 100 },
      };
    case "strict":
      return {
        tier,
        helmet: true,
        cors: { origin: false },
        rateLimit: { windowMs: 60000, max: 50 },
      };
    case "relaxed":
      return {
        tier,
        helmet: true,
        cors: { origin: true },
        rateLimit: false,
      };
    case "minimal":
      return {
        tier,
        helmet: false,
        rateLimit: false,
      };
    case "standard":
    default:
      return {
        tier,
        helmet: true,
        cors: { origin: true },
        rateLimit: false,
      };
  }
}
