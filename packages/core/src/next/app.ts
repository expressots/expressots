/**
 * `createApp()`: reads the records, builds the container once, registers
 * the routes on micro's router, and returns the application as a value.
 * No I/O happens here: side effects wait for `start()`, which `serve()`
 * calls before it listens.
 */

import {
  micro,
  type FetchHandler,
  type Middleware,
  type RouteContext,
} from "@expressots/micro";
import { FrameworkError } from "../diagnostics/framework-error.js";
import { errorTypeUriForStatus } from "../error/error-type.js";
import { Container, scopeOf } from "./container.js";
import type {
  ControllerRecord,
  Input,
  Method,
  ModuleRecord,
  ProviderInput,
  ProviderRecord,
  Scope,
  SourceLocation,
  StandardSchema,
} from "./records.js";
import { providerRecord, rootModule } from "./registry.js";
import {
  check,
  validationResponse,
  type Checked,
  type FieldError,
  type Part,
} from "./schema.js";
import { nameOf, type Class, type Token } from "./tokens.js";

/**
 * Options of {@link createApp}.
 * @public API
 */
export interface CreateAppOptions {
  /** A prefix for every route, e.g. `"/api"`. */
  prefix?: string;
  /** micro middleware for every request, in order, before the routes. */
  middleware?: ReadonlyArray<Middleware>;
  /** As micro's: decides what an error response tells. Defaults from `NODE_ENV`. */
  environment?: string;
  /** The largest body read, in bytes, as micro's. Defaults to 1 MiB. */
  maxBodySize?: number;
  /** Providers that replace the modules' own for the same token: for tests. */
  overrides?: ReadonlyArray<ProviderInput>;
}

/**
 * The whole application as data, for `check`, `inspect`, Studio and an MCP
 * server. Names only: a provider's value never appears.
 * @public API
 */
export interface AppDescription {
  version: 1;
  prefix: string;
  modules: Array<{
    name: string;
    controllers: Array<string>;
    providers: Array<string>;
    imports: Array<string>;
    source?: SourceLocation;
  }>;
  routes: Array<{
    method: Method;
    path: string;
    controller: string;
    handler: string;
    status: number;
    validates: Array<Part>;
    scope: "application" | "request";
    source?: SourceLocation;
  }>;
  providers: Array<{
    token: string;
    kind: "class" | "value" | "factory";
    scope: Scope;
    module: string;
  }>;
  edges: Array<{ from: string; to: string }>;
  middleware: Array<string>;
}

/**
 * An application made by {@link createApp}.
 * @public API
 */
export interface App<Env = unknown> {
  /** The fetch handler: export it on Workers, call it in a test. It starts the app on its first request. */
  readonly handler: FetchHandler<Env>;
  /** The routes, as micro lists them. */
  routes(): Array<{ method: string; path: string }>;
  /** The application as data. */
  describe(): AppDescription;
  /** Run the providers' `onBootstrap()`, once, dependencies first. `serve()` calls it before listening. */
  start(): Promise<void>;
  /** Run the providers' `onShutdown()`, in reverse. `serve()` calls it when the server closes. */
  stop(): Promise<void>;
}

const RESPOND = Symbol.for("expressots.micro.respond");
const BODYLESS = new Set(["GET", "HEAD"]);

/** Join path pieces as micro does: one leading slash, none trailing. */
function joinPath(...pieces: Array<string>): string {
  const joined = `/${pieces.join("/")}`.replace(/\/{2,}/g, "/");
  return joined.length > 1 ? joined.replace(/\/$/, "") : joined;
}

function environmentOf(options: CreateAppOptions): string {
  if (options.environment) return options.environment;
  const runtime = globalThis as {
    process?: { env?: Record<string, string | undefined> };
  };
  return (
    runtime.process?.env?.NODE_ENV ??
    (runtime.process ? "development" : "production")
  );
}

/** Modules in the order their providers are listed: imports first, each once. */
function collectModules(root: ModuleRecord): Array<ModuleRecord> {
  const seen = new Set<ModuleRecord>();
  const order: Array<ModuleRecord> = [];
  const visit = (record: ModuleRecord): void => {
    if (seen.has(record)) return;
    seen.add(record);
    record.imports.forEach(visit);
    order.push(record);
  };
  visit(root);
  return order;
}

/**
 * A handler's result under a route's own status. A `Response`, `undefined`
 * or a string pass to micro as they are; a value becomes JSON with the status.
 */
function withStatus(
  request: Request,
  result: unknown,
  status: number,
): unknown {
  if (result instanceof Promise)
    return result.then((value) => withStatus(request, value, status));
  if (
    result instanceof Response ||
    result === undefined ||
    typeof result === "string"
  )
    return result;
  return json(request, result, status);
}

/** A value as JSON with a status: micro's light response on Node, a Response elsewhere. */
function json(request: Request, value: unknown, status: number): Response {
  const body = JSON.stringify(value);
  const respond = (request as unknown as Record<symbol, unknown>)[RESPOND];
  if (body !== undefined && typeof respond === "function") {
    return (
      respond as (
        body: string,
        status: number,
        headers: Record<string, string>,
      ) => Response
    ).call(request, body, status, { "content-type": "application/json" });
  }
  return Response.json(value, { status });
}

/**
 * Make an application from its root module.
 *
 * @example
 * ```typescript
 * export const app = createApp(AppModule, { prefix: "/api" });
 * await serve(app, { port: 3000 }); // from @expressots/micro/node
 * ```
 * @throws FrameworkError with its code, when the wiring is wrong: nothing
 *   provides a dependency (EXP1001), a singleton injects a request-scoped
 *   provider (EXP1003), a cycle (EXP1004), a token provided twice (EXP1006).
 * @public API
 */
export function createApp<Env = unknown>(
  root: ModuleRecord | Class,
  options: CreateAppOptions = {},
): App<Env> {
  const modules = collectModules(rootModule(root));
  const production = environmentOf(options) === "production";

  // Providers by token, each listed once, with the module that lists it.
  const providers = new Map<
    Token,
    { record: ProviderRecord; module: string }
  >();
  const controllers: Array<ControllerRecord> = [];
  for (const record of modules) {
    for (const provider of record.providers) {
      const listed = providers.get(provider.token);
      if (listed) {
        const name = nameOf(provider.token);
        throw new FrameworkError(
          `${name} is provided twice, by ${listed.module} and ${record.name}.`,
          "EXP1006",
          {
            fix: "Keep one of them, or replace it in a test with createApp(..., { overrides }).",
          },
        );
      }
      providers.set(provider.token, { record: provider, module: record.name });
    }
    for (const entry of record.controllers) {
      if (controllers.includes(entry)) continue;
      controllers.push(entry);
      providers.set(entry.provider.token, {
        record: entry.provider,
        module: record.name,
      });
    }
  }
  for (const override of options.overrides ?? []) {
    const record = providerRecord(override);
    providers.set(record.token, {
      record,
      module: providers.get(record.token)?.module ?? "overrides",
    });
  }

  // Wire everything now, so a mistake stops the start. Constructors only
  // wire (rule 3), which is what makes this safe to do without I/O.
  const container = new Container(
    [...providers.values()].map((entry) => entry.record),
  );
  for (const { record } of providers.values()) {
    if (scopeOf(record) === "application") container.get(record.token);
  }
  for (const entry of controllers) {
    // A request-scoped controller is made once on a trial request, so a
    // missing provider or a cycle under it shows now, not on a request.
    if (scopeOf(entry.provider) !== "application")
      container.get(entry.provider.token, new Map());
  }

  const router = micro<Env>({
    globalPrefix: options.prefix,
    environment: options.environment,
    maxBodySize: options.maxBodySize,
  });
  if (options.middleware?.length) router.use(...options.middleware);

  for (const entry of controllers) {
    const perRequest = scopeOf(entry.provider) !== "application";
    const shared = perRequest ? undefined : container.get(entry.provider.token);
    for (const route of entry.routes) {
      const {
        body,
        params,
        query,
        status = 200,
        middleware = [],
      } = route.options;
      const run = (input: Record<string, unknown>): unknown => {
        const instance = perRequest
          ? container.get(entry.provider.token, new Map())
          : shared;
        const result = route.call(instance, input as unknown as Input);
        return status === 200
          ? result
          : withStatus(input.request as Request, result, status);
      };
      const readsBody = body !== undefined || !BODYLESS.has(route.method);
      const handler = (request: Request, ctx: RouteContext<Env>): unknown => {
        const input: Record<string, unknown> = {
          request,
          env: ctx.env,
          params: ctx.params,
          query: ctx.query,
          body: undefined,
        };
        // Each part is checked only where the route has a schema for it,
        // and with no promise where the schema answers at once.
        const errors: Array<FieldError> = [];
        const take = (part: Part, outcome: Checked): void => {
          if ("errors" in outcome) errors.push(...outcome.errors);
          else input[part] = outcome.value;
        };
        const pending: Array<Promise<void>> = [];
        const checkPart = (
          part: Part,
          schema: StandardSchema,
          value: unknown,
        ): void => {
          const outcome = check(schema, value, part);
          if (outcome instanceof Promise)
            pending.push(outcome.then((done) => take(part, done)));
          else take(part, outcome);
        };
        const finish = (): unknown => {
          if (errors.length > 0)
            return validationResponse(errors, ctx.url.pathname);
          return run(input);
        };
        const afterParts = (): unknown =>
          pending.length > 0 ? Promise.all(pending).then(finish) : finish();
        if (params) checkPart("params", params, ctx.params);
        if (query) checkPart("query", query, ctx.query);
        if (!readsBody) return afterParts();
        return ctx.body().then((value) => {
          if (body) checkPart("body", body, value);
          else input.body = value;
          return afterParts();
        });
      };
      const register = router[route.method.toLowerCase() as "get"] as (
        path: string,
        ...handlers: Array<unknown>
      ) => unknown;
      register.call(
        router,
        joinPath(entry.prefix, route.path),
        ...middleware,
        handler,
      );
    }
  }

  // The life cycle: onBootstrap() in the order instances were made, which
  // puts every dependency before what needs it; onShutdown() in reverse.
  let starting: Promise<void> | undefined;
  let started = false;
  const start = (): Promise<void> =>
    (starting ??= (async (): Promise<void> => {
      for (const instance of container.created) {
        const hook = (instance as { onBootstrap?: () => unknown } | null)
          ?.onBootstrap;
        if (typeof hook === "function") await hook.call(instance);
      }
      started = true;
    })());
  const stop = async (): Promise<void> => {
    for (const instance of [...container.created].reverse()) {
      const hook = (instance as { onShutdown?: () => unknown } | null)
        ?.onShutdown;
      if (typeof hook === "function") await hook.call(instance);
    }
  };

  const unavailable = (error: unknown, request: Request): Response => {
    const message = error instanceof Error ? error.message : String(error);
    return new Response(
      JSON.stringify({
        type: errorTypeUriForStatus(503),
        title: "Service Unavailable",
        status: 503,
        detail: production
          ? "The application did not start."
          : `The application did not start: ${message}`,
        instance: new URL(request.url).pathname,
        errorCode: "EXP4003",
      }),
      { status: 503, headers: { "content-type": "application/problem+json" } },
    );
  };
  let reported = false;
  const firstRequest: FetchHandler<Env> = async (request, env, ctx) => {
    try {
      await start();
    } catch (error) {
      if (!reported) {
        reported = true;
        console.error(
          "[expressots] The application did not start: onBootstrap() failed.",
          error,
        );
      }
      return unavailable(error, request);
    }
    return router.handler(request, env, ctx);
  };
  const handler: FetchHandler<Env> = (request, env, ctx) =>
    started
      ? router.handler(request, env, ctx)
      : firstRequest(request, env, ctx);

  const describe = (): AppDescription => {
    const nameOfModule = (record: ModuleRecord): string => record.name;
    return {
      version: 1,
      prefix: options.prefix ?? "",
      modules: modules.map((record) => ({
        name: record.name,
        controllers: record.controllers.map((entry) => entry.name),
        providers: record.providers.map((provider) => nameOf(provider.token)),
        imports: record.imports.map(nameOfModule),
        ...(record.source ? { source: record.source } : {}),
      })),
      routes: controllers.flatMap((entry) =>
        entry.routes.map((route) => ({
          method: route.method,
          path: joinPath(options.prefix ?? "", entry.prefix, route.path),
          controller: entry.name,
          handler: route.name,
          status: route.options.status ?? 200,
          validates: (["body", "params", "query"] as const).filter(
            (part) => route.options[part],
          ),
          scope:
            scopeOf(entry.provider) === "application"
              ? ("application" as const)
              : ("request" as const),
          ...(entry.source ? { source: entry.source } : {}),
        })),
      ),
      providers: [...providers.values()]
        .filter(
          ({ record }) =>
            !controllers.some((entry) => entry.provider === record),
        )
        .map(({ record, module: owner }) => ({
          token: nameOf(record.token),
          kind:
            "useValue" in record
              ? ("value" as const)
              : "useClass" in record
                ? ("class" as const)
                : ("factory" as const),
          scope: scopeOf(record),
          module: owner,
        })),
      edges: [...container.edges],
      middleware: (options.middleware ?? []).map(
        (entry) => entry.name || "(anonymous)",
      ),
    };
  };

  return Object.freeze({
    handler,
    routes: () => router.routes(),
    describe,
    start,
    stop,
  });
}
