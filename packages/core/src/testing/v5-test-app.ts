/**
 * `createTestApp()` for a v5 application. It knows one by its shape and
 * imports only types from `../next`, so a v4 test never loads the v5 API.
 */

import type { Container as V4Container } from "../di/inversify.js";
import { FrameworkError } from "../diagnostics/framework-error.js";
import type { App, CreateAppOptions, createApp } from "../next/app.js";
import type { Container } from "../next/container.js";
import type { ProviderInput } from "../next/records.js";
import type { Token, TypedToken } from "../next/tokens.js";
import { createFluentRequest } from "./fluent-request.js";
import { closeInProcess, openInProcess } from "./in-process.js";
import type {
  CreateTestAppOptions,
  MockProviderConfig,
  ServiceIdentifier,
  TestAppResult,
} from "./testing.interfaces.js";

/** What a test may name a provider by; a v5 application has the class and the token. */
type Id<T = unknown> = ServiceIdentifier<T> | TypedToken<T>;

/** What `createApp()` leaves on an application for this file. */
const PARTS = Symbol.for("expressots.next.parts");

/**
 * What `serve()` puts on a request for `ctx.clientAddress` and
 * `clientAddress(request)` to read: `CLIENT_ADDRESS` in @expressots/micro,
 * which exports it to nobody, so it is reached by its registered name.
 */
const FROM_LOCALHOST = {
  [Symbol.for("expressots.micro.clientAddress")]: (): string => "127.0.0.1",
};

interface Parts {
  container: Container;
  createApp: typeof createApp;
  root: Parameters<typeof createApp>[0];
  options: CreateAppOptions;
}

type AppWithParts = App<never> & { [PARTS](): Parts };

/** Whether a value is an application from v5's `createApp()`. */
export function isV5App(value: unknown): value is App<never> {
  return typeof value === "object" && value !== null && PARTS in value;
}

/** A v5 token: a class, or what `token()` returns. */
function tokenOf(id: Id): Token {
  if (typeof id === "string" || typeof id === "symbol")
    throw new FrameworkError(
      `${String(id)} is a ${typeof id}, and a v5 application has no provider under one.`,
      "EXP4007",
      { fix: "Give the class, or the token() its module lists." },
    );
  return id as Token;
}

/**
 * A mock as createApp() takes an override. Made once for the application,
 * as v4 makes it: a singleton that injects it can.
 */
function overrideOf(mock: MockProviderConfig): ProviderInput {
  const provide = tokenOf(mock.provide);
  const { useValue, useFactory, useClass } = mock;
  if (useValue !== undefined) return { provide, useValue };
  if (useFactory) return { provide, useFactory, scope: "application" };
  if (useClass)
    return {
      provide,
      useClass: useClass as new () => unknown,
      scope: "application",
    };
  throw new FrameworkError(
    `mockProviders names ${provide.name} but gives nothing to put in its place.`,
    "EXP4007",
    { fix: "Add useValue, useFactory or useClass." },
  );
}

/** A method v4 has and a v5 application cannot have: it says what to do instead. */
function refuse(name: string): () => never {
  return () => {
    throw new FrameworkError(
      `${name}() cannot change a v5 application: its providers are already wired.`,
      "EXP4007",
      {
        fix: "Pass createTestApp(app, { mockProviders: [{ provide, useValue }] }).",
      },
    );
  };
}

/** Set variables; the function returned puts back what was there. */
function setEnv(variables: Record<string, string>): () => void {
  const before = Object.keys(variables).map(
    (name) => [name, process.env[name]] as const,
  );
  Object.assign(process.env, variables);
  return () => {
    for (const [name, value] of before) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  };
}

function partsOf(app: App<never>): Parts {
  return (app as AppWithParts)[PARTS]();
}

/**
 * Make the application again and start it, so that a test gets its own
 * instances: an application starts once, and one that failed to start stays
 * failed.
 */
export async function createV5TestApp(
  original: App<never>,
  options: CreateTestAppOptions,
): Promise<Omit<TestAppResult, "cleanup">> {
  const restoreEnv = setEnv({ ...options.env, NODE_ENV: "test" });
  let app: App<never> | undefined;
  try {
    const { createApp, root, options: given } = partsOf(original);
    const overrides = [
      ...(given.overrides ?? []),
      ...(options.mockProviders ?? []).map(overrideOf),
    ];
    // Its warnings were printed when the test imported it: not again per test.
    const warnAgain = setEnv({ EXPRESSOTS_DEV_WARNINGS: "off" });
    try {
      app = createApp<never>(root, { ...given, overrides });
    } finally {
      warnAgain();
    }
    await app.start();
  } catch (error) {
    if (options.shutdown)
      await app
        ?.stop()
        .catch((failed) =>
          console.error(
            "shutdown() failed, after the start that failed",
            failed,
          ),
        );
    restoreEnv();
    throw error;
  }

  const { container } = partsOf(app);
  const pending = new Set<Promise<unknown>>();
  const context = {
    waitUntil(promise: Promise<unknown>): void {
      const settled = promise
        .catch((error) => console.error("waitUntil() promise failed", error))
        .finally(() => pending.delete(settled));
      pending.add(settled);
    },
  };
  const baseUrl = openInProcess((request) =>
    app.handler(Object.assign(request, FROM_LOCALHOST), undefined, context),
  );
  let closing: Promise<void> | undefined;
  const close = async (): Promise<void> => {
    closeInProcess(baseUrl);
    try {
      while (pending.size > 0) await Promise.all(pending);
      await app.stop();
    } finally {
      restoreEnv();
    }
  };

  const get = <T>(id: Id<T>): T =>
    container.get(tokenOf(id) as Token<T>, new Map());
  const isBound = (id: Id): boolean => {
    if (typeof id === "string" || typeof id === "symbol") return false;
    const token = tokenOf(id);
    // A provider no module lists and nothing has injected yet has no record:
    // asking for it, as inject() with `optional` does, tells.
    return (
      container["records"].has(token) ||
      container.resolve(
        token,
        { container, owner: "", frame: new Map(), chain: [] },
        true,
      ) !== undefined
    );
  };
  return {
    app: {
      get,
      isBound,
      close: () => (closing ??= close()),
      overrideProvider: refuse("overrideProvider"),
      getHttpServer: (): never => {
        throw new FrameworkError(
          "A v5 test application has no HTTP server: its requests are answered in process.",
          "EXP4007",
          {
            fix: "Use the request createTestApp() returns, or serve(app, { port: 0 }) from @expressots/micro/node.",
          },
        );
      },
    },
    container: {
      get,
      isBound,
      bind: refuse("container.bind"),
      rebind: refuse("container.rebind"),
      unbind: refuse("container.unbind"),
    } as unknown as V4Container,
    request: createFluentRequest(baseUrl),
    port: 0,
    baseUrl,
  };
}
