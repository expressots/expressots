/**
 * `createTestApp()` for a v5 application. It reaches the application through
 * what `createApp()` left on it and imports only types of v5, so a v4 test
 * that comes here through `@expressots/compat` does not load the v5 API.
 */

import { FrameworkError } from "../diagnostics/framework-error.js";
import type { App, CreateAppOptions, createApp } from "../next/app.js";
import type { Container } from "../next/container.js";
import type { ProviderInput } from "../next/records.js";
import type { Token } from "../next/tokens.js";
import { removedFromCore } from "../removed.js";
import { createFluentRequest, type Unsent } from "./fluent-request.js";
import { closeInProcess, openInProcess } from "./in-process.js";
import type {
  CreateTestAppOptions,
  MockProviderConfig,
  TestAppResult,
} from "./testing.interfaces.js";

/** What `createApp()` leaves on an application for this file. */
const PARTS = Symbol.for("expressots.next.parts");

interface Parts {
  container: Container;
  createApp: typeof createApp;
  root: Parameters<typeof createApp>[0];
  options: CreateAppOptions;
}

/**
 * What `serve()` puts on a request for `ctx.clientAddress` and
 * `clientAddress(request)` to read: `CLIENT_ADDRESS` in @expressots/micro,
 * which exports it to nobody, so it is reached by its registered name.
 */
const FROM_LOCALHOST = {
  [Symbol.for("expressots.micro.clientAddress")]: (): string => "127.0.0.1",
};

/**
 * What `rateLimit()` tells test applications apart by, to count for each from
 * zero: `TEST_APP` in @expressots/micro, reached as the one above.
 */
const TEST_APP = Symbol.for("expressots.micro.testApp");

/** Whatever its environment: a test gives it none, as `serve()` does. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyApp = App<any>;

/** Whether a value is an application from v5's `createApp()`. @internal */
export function isV5App(value: unknown): value is AnyApp {
  return typeof value === "object" && value !== null && PARTS in value;
}

/** A v5 token: a class, or what `token()` returns. */
function tokenOf<T>(id: Token<T> | string | symbol): Token<T> {
  if (typeof id === "string" || typeof id === "symbol")
    throw new FrameworkError(
      `${String(id)} is a ${typeof id}, and a v5 application has no provider under one.`,
      "EXP4007",
      { fix: "Give the class, or the token() its module lists." },
    );
  return id;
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

/** What each open `setEnv()` replaced, oldest first. */
const replaced: Array<Map<string, string | undefined>> = [];

/**
 * Set variables; the function returned puts back what was there. Test
 * applications close in any order: a variable that a later one has set too
 * stays, and the later one puts back what this one would have.
 */
function setEnv(variables: Record<string, string>): () => void {
  const before = new Map(
    Object.keys(variables).map((name) => [name, process.env[name]]),
  );
  replaced.push(before);
  Object.assign(process.env, variables);
  return () => {
    const [, ...later] = replaced.splice(replaced.indexOf(before));
    replaced.push(...later);
    for (const [name, value] of before) {
      const next = later.find((other) => other.has(name));
      if (next) next.set(name, value);
      else if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  };
}

/** A test that forgot `.execute()` would pass without having checked anything. */
function refuseUnsent(unsent: Unsent): void {
  if (unsent.size === 0) return;
  const requests = [...unsent].map((request) => request.describe());
  throw new FrameworkError(
    `${requests.length === 1 ? "A test request was" : `${requests.length} test requests were`} never sent, so what the test expects of the answer was not checked.`,
    "EXP1015",
    {
      requestedBy: requests.join("\n    "),
      why: "test.request only builds a request: awaiting it does not send it.",
      fix: "end it with .execute(): await test.request.get(path).expectStatus(200).execute().",
    },
  );
}

function partsOf(app: AnyApp): Parts {
  return (app as AnyApp & { [PARTS](): Parts })[PARTS]();
}

/**
 * Start an application for a test and send it requests in process, with no
 * port. The test gets its own copy, with its own instances, whatever other
 * tests did.
 *
 * @example
 * ```typescript
 * const test = await createTestApp(app, {
 *   mockProviders: [{ provide: Mailer, useValue: { send: jest.fn() } }],
 * });
 * await test.request.get("/users/1").expectStatus(200).execute();
 * await test.cleanup();
 * ```
 *
 * @param app - What `createApp()` returned.
 * @param options - Mocks, and variables for `process.env`.
 * @throws What the application's start throws, after stopping what had started.
 * @public API
 */
export function createTestApp(
  app: AnyApp,
  options: CreateTestAppOptions = {},
): Promise<TestAppResult> {
  return startTestApp(app, options, true);
}

/**
 * Make the application again and start it, so that a test gets its own
 * instances: an application starts once, and one that failed to start stays
 * failed.
 *
 * @param stopFailed - Whether a start that fails stops what had started.
 * @internal
 */
export async function startTestApp(
  original: AnyApp,
  options: CreateTestAppOptions,
  stopFailed: boolean,
): Promise<TestAppResult> {
  if (!isV5App(original))
    throw typeof original === "function"
      ? removedFromCore("createTestApp() with an application class")
      : new FrameworkError(
          "createTestApp() was given something createApp() did not return.",
          "EXP4007",
          { fix: "Pass the application: createTestApp(createApp([…]))." },
        );
  const restoreEnv = setEnv({ ...options.env, NODE_ENV: "test" });
  let app: AnyApp | undefined;
  try {
    const { createApp, root, options: given } = partsOf(original);
    const overrides = [
      ...(given.overrides ?? []),
      ...(options.mockProviders ?? []).map(overrideOf),
    ];
    // Its warnings were printed when the test imported it: not again per test.
    const warnAgain = setEnv({ EXPRESSOTS_DEV_WARNINGS: "off" });
    try {
      app = createApp(root, { ...given, overrides });
    } finally {
      warnAgain();
    }
    await app.start();
  } catch (error) {
    if (stopFailed)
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
  const marks = { ...FROM_LOCALHOST, [TEST_APP]: {} };
  const baseUrl = openInProcess((request) =>
    app.handler(Object.assign(request, marks), undefined, context),
  );
  const unsent: Unsent = new Set();
  let closing: Promise<void> | undefined;
  const close = async (): Promise<void> => {
    closeInProcess(baseUrl);
    try {
      while (pending.size > 0) await Promise.all(pending);
      await app.stop();
    } finally {
      restoreEnv();
    }
    // Last: the next test finds everything cleaned up.
    refuseUnsent(unsent);
  };

  const cleanup = (): Promise<void> => (closing ??= close());
  const get = <T>(id: Token<T>): T => container.get(tokenOf(id), new Map());
  const isBound = (id: Token): boolean => {
    if (typeof id === "string" || typeof id === "symbol") return false;
    const token = tokenOf(id);
    // A provider no module lists and nothing has injected yet has no record:
    // asking for it, as inject() with `optional` does, tells.
    return (
      container.records.has(token) ||
      container.resolve(
        token,
        { container, owner: "", frame: new Map(), chain: [] },
        true,
      ) !== undefined
    );
  };
  return {
    app: { get, isBound, close: cleanup },
    request: createFluentRequest(baseUrl, unsent),
    baseUrl,
    cleanup,
  };
}
