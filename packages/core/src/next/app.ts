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
import {
  isBuiltInGuard,
  principalOf,
  type Authenticator,
  type Identity,
  type Guard,
  type GuardInput,
  type Principal,
} from "./auth.js";
import { Container, scopeOf } from "./container.js";
import { EventEmitter, listenersOf } from "./events.js";
import type { Interceptor, InterceptorInput } from "./interceptors.js";
import type { Bootstrap, Shutdown } from "./lifecycle.js";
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
import {
  combineModules,
  inferredScope,
  providerRecord,
  provideScopes,
} from "./registry.js";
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
  /**
   * Says who is calling, on routes with guards: a provider class the
   * container creates. A guarded route needs one (EXP1007).
   */
  authenticate?: Class<Authenticator>;
  /**
   * Guards for every route but those marked `public: true`. With
   * `[requireAuth()]`, every route needs a caller unless it says otherwise.
   */
  guards?: ReadonlyArray<GuardInput>;
  /** Interceptors around every handler, outermost. */
  interceptors?: ReadonlyArray<InterceptorInput>;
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
    /** Every guard that runs, the application's and the controller's first. */
    guards: Array<string>;
    /** Every interceptor around the handler, outermost first. */
    interceptors: Array<string>;
    /** Marked `public: true`: the application's guards do not apply. */
    public: boolean;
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
  /** The provider named in `authenticate`, if any. */
  authenticator?: string;
  /** Who reacts to which event, in the order they run. */
  listeners: Array<{ event: string; listener: string; priority: number }>;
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
  /** Run the providers' `bootstrap()`, once, dependencies first. `serve()` calls it before listening. */
  start(): Promise<void>;
  /** Run the providers' `shutdown()`, in reverse. `serve()` calls it when the server closes. */
  stop(): Promise<void>;
}

const RESPOND = Symbol.for("expressots.micro.respond");
const BODYLESS = new Set(["GET", "HEAD"]);

/** A request's headers as a plain object, names in lower case. */
function headersOf(request: Request): Record<string, string> {
  const out = Object.create(null) as Record<string, string>;
  request.headers.forEach((value, key) => {
    out[key] = value;
  });
  return out;
}

/** The `Cookie` header as an object: the first value of a name wins. */
function cookiesOf(header: string | null): Record<string, string> {
  const out = Object.create(null) as Record<string, string>;
  if (!header) return out;
  for (const pair of header.split(";")) {
    const eq = pair.indexOf("=");
    if (eq < 0) continue;
    const name = pair.slice(0, eq).trim();
    if (!name || name in out) continue;
    let value = pair.slice(eq + 1).trim();
    if (value.length > 1 && value.startsWith('"') && value.endsWith('"'))
      value = value.slice(1, -1);
    try {
      value = decodeURIComponent(value);
    } catch {
      // Not percent-encoded as it should be: given as sent.
    }
    out[name] = value;
  }
  return out;
}

const HEADERS = Symbol("headers");
const COOKIES = Symbol("cookies");

/**
 * The handler's one object. Headers and cookies are read only when a
 * handler asks for them, so a route that does not pays nothing. (Symbol
 * keys, not `#private` fields: core's target compiles those to WeakMaps,
 * which would cost every request.)
 */
class RouteInput {
  body: unknown = undefined;
  principal: Principal | undefined = undefined;
  [HEADERS]: Record<string, string> | undefined = undefined;
  [COOKIES]: Record<string, string> | undefined = undefined;
  constructor(
    readonly request: Request,
    readonly env: unknown,
    public params: unknown,
    public query: unknown,
  ) {}
  get headers(): Record<string, string> {
    return (this[HEADERS] ??= headersOf(this.request));
  }
  set headers(value: Record<string, string>) {
    this[HEADERS] = value;
  }
  get cookies(): Record<string, string> {
    return (this[COOKIES] ??= cookiesOf(this.request.headers.get("cookie")));
  }
}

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

const REFUSALS = {
  401: {
    title: "Unauthorized",
    detail: "This route needs an authenticated caller.",
    errorCode: "EXP2005",
  },
  403: {
    title: "Forbidden",
    detail: "The caller is not allowed to do this.",
    errorCode: "EXP2006",
  },
} as const;

/**
 * A refusal by a guard: 401 with no caller, 403 with one. It never says
 * why, and no cache keeps it. Written as micro writes a handler's value
 * where it can, so a refusal costs no more than an answer.
 */
function refusal(
  request: Request,
  status: 401 | 403,
  instance: string,
  scheme: string,
): Response {
  const headers: Record<string, string> = {
    "content-type": "application/problem+json",
    "cache-control": "no-store",
  };
  if (status === 401) headers["www-authenticate"] = scheme;
  const body = JSON.stringify({
    type: errorTypeUriForStatus(status),
    title: REFUSALS[status].title,
    status,
    detail: REFUSALS[status].detail,
    instance,
    errorCode: REFUSALS[status].errorCode,
  });
  const respond = (request as unknown as Record<symbol, unknown>)[RESPOND];
  if (typeof respond === "function") {
    return (
      respond as (
        body: string,
        status: number,
        headers: Record<string, string>,
      ) => Response
    ).call(request, body, status, headers);
  }
  return new Response(body, { status, headers });
}

/** The name a guard or interceptor goes by in describe(). */
function labelOf(input: GuardInput | InterceptorInput): string {
  if (typeof input === "function") return input.name;
  return (input as { name?: string }).name || "(anonymous)";
}

/**
 * Make an application from its modules.
 *
 * @example
 * ```typescript
 * export const app = createApp([UserModule, AdminModule], { prefix: "/api" });
 * await serve(app, { port: 3000 }); // from @expressots/micro/node
 * ```
 * @throws FrameworkError with its code, when the wiring is wrong: nothing
 *   provides a dependency (EXP1001), a singleton injects a request-scoped
 *   provider (EXP1003), a cycle (EXP1004), a token provided twice (EXP1006).
 * @public API
 */
export function createApp<Env = unknown>(
  root: ModuleRecord | ReadonlyArray<ModuleRecord>,
  options: CreateAppOptions = {},
): App<Env> {
  const modules = collectModules(
    Array.isArray(root)
      ? combineModules(...(root as ReadonlyArray<ModuleRecord>))
      : (root as ModuleRecord),
  );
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
      // A controller whose scope was not given starts per request, and
      // is settled below, once what it injects is known.
      providers.set(entry.provider.token, {
        record: inferredScope.has(entry)
          ? { ...entry.provider, scope: "request" }
          : entry.provider,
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

  // Guards, interceptors and the authenticator given as classes are
  // provided by createApp itself: no module has to list them.
  // They are made once, at start, so they cannot be made per request.
  const provide = (cls: Class, owner: string): void => {
    if (providers.has(cls)) return;
    const scope = provideScopes.get(cls) ?? "application";
    if (scope === "request") {
      throw new FrameworkError(
        `createApp() keeps one ${cls.name} for the application, but @provide() makes it per request.`,
        "EXP1003",
        {
          requestedBy: owner,
          fix: `Mark ${cls.name} with @provideSingleton(), or leave the decorator off.`,
        },
      );
    }
    providers.set(cls, {
      record: { token: cls, useClass: cls, scope },
      module: owner,
    });
  };
  const classes = (
    list: ReadonlyArray<GuardInput | InterceptorInput> | undefined,
  ): Array<Class> =>
    (list ?? []).filter(
      (item) => typeof item === "function",
    ) as unknown as Array<Class>;
  if (options.authenticate) provide(options.authenticate, "createApp");
  for (const cls of [
    ...classes(options.guards),
    ...classes(options.interceptors),
  ])
    provide(cls, "createApp");
  for (const entry of controllers) {
    for (const cls of [
      ...classes(entry.guards),
      ...classes(entry.interceptors),
    ])
      provide(cls, entry.name);
    for (const route of entry.routes) {
      for (const cls of [
        ...classes(route.options.guards),
        ...classes(route.options.interceptors),
      ]) {
        provide(cls, entry.name);
      }
    }
  }
  // The emitter every application has, and the data-style listeners' dependencies.
  const emitter = new EventEmitter();
  if (!providers.has(EventEmitter)) {
    providers.set(EventEmitter, {
      record: { token: EventEmitter, useValue: emitter },
      module: "createApp",
    });
  }
  const dataListeners = modules.flatMap((record) => record.listeners ?? []);
  for (const listener of dataListeners) {
    if (listener.deps)
      providers.set(listener.deps.token, {
        record: listener.deps,
        module: "listeners",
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
  // Each request-scoped controller is made once on a trial request, so a
  // missing provider or a cycle under it shows now, not on a request. One
  // whose scope was not given, and that injects nothing made per request,
  // then lives once per application, as most do.
  const controllerScope = new Map<ControllerRecord, Scope>();
  for (const entry of controllers) {
    let scope = scopeOf(entry.provider);
    if (inferredScope.has(entry) || scope !== "application") {
      const frame = new Map();
      container.get(entry.provider.token, frame);
      if (inferredScope.has(entry) && frame.size === 1) {
        container.replace(entry.provider);
        providers.set(entry.provider.token, {
          record: entry.provider,
          module: providers.get(entry.provider.token)!.module,
        });
        scope = "application";
      } else if (inferredScope.has(entry)) scope = "request";
    }
    controllerScope.set(entry, scope);
  }

  // Listeners: found on the providers, subscribed to the instances made above.
  const listenerList: Array<{
    event: string;
    listener: string;
    priority: number;
  }> = [];
  for (const { record } of providers.values()) {
    if (!("useClass" in record)) continue;
    const declared = listenersOf(record.useClass);
    if (declared.length === 0) continue;
    if (scopeOf(record) !== "application") {
      throw new FrameworkError(
        `${record.useClass.name} handles events (@onEvent) but is created per ${scopeOf(record) === "request" ? "request" : "injection"}.`,
        "EXP1008",
        {
          fix: `Use @provideSingleton() on ${record.useClass.name}, or leave @provide() off: @onEvent alone makes it once per application.`,
        },
      );
    }
    const instance = container.get(record.token);
    for (const listener of declared) {
      emitter.subscribe(listener.event, {
        name: listener.name,
        priority: listener.priority,
        run: (event) => listener.call(instance, event),
      });
      listenerList.push({
        event: listener.event.name,
        listener: listener.name,
        priority: listener.priority,
      });
    }
  }
  for (const listener of dataListeners) {
    const deps = listener.deps ? container.get(listener.deps.token) : undefined;
    emitter.subscribe(listener.event, {
      name: listener.name,
      priority: listener.priority,
      run: (event) => listener.call(deps, event),
    });
    listenerList.push({
      event: listener.event.name,
      listener: listener.name,
      priority: listener.priority,
    });
  }
  listenerList.sort((a, b) => a.priority - b.priority);
  const hasListeners = listenerList.length > 0;

  const guardOf = (input: GuardInput): Guard =>
    typeof input === "function" ? container.get(input as Token<Guard>) : input;
  const interceptorOf = (input: InterceptorInput): Interceptor =>
    typeof input === "function"
      ? container.get(input as Token<Interceptor>)
      : input;
  const authenticator = options.authenticate
    ? container.get(options.authenticate as Token<Authenticator>)
    : undefined;
  const scheme = authenticator?.scheme ?? "Bearer";

  /** The guards a route runs, the application's and the controller's first. */
  const guardsFor = (
    entry: ControllerRecord,
    route: ControllerRecord["routes"][number],
  ): Array<GuardInput> => {
    // A guard that comes twice runs once: the same class, or the same
    // built-in guard, as when a route repeats the application's requireAuth()
    // to type its principal.
    const seen = new Set<unknown>();
    return [
      ...(route.options.public ? [] : (options.guards ?? [])),
      ...(entry.guards ?? []),
      ...(route.options.guards ?? []),
    ].filter((guard) => {
      const key = isBuiltInGuard(guard) ? `built-in ${guard.name}` : guard;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };
  const interceptorsFor = (
    entry: ControllerRecord,
    route: ControllerRecord["routes"][number],
  ): Array<InterceptorInput> => [
    ...(options.interceptors ?? []),
    ...(entry.interceptors ?? []),
    ...(route.options.interceptors ?? []),
  ];

  // Two routes that answer the same request (EXP1009). The router would
  // keep both and serve the first, silently: a guarded route could hide
  // behind a public one. Parameter names do not matter to the match, so
  // `/users/:id` and `/users/:userId` are the same route.
  const answering = new Map<string, string>();
  for (const entry of controllers) {
    for (const route of entry.routes) {
      const path = joinPath(options.prefix ?? "", entry.prefix, route.path);
      const key = `${route.method} ${path.replace(/:[^/]+/g, ":")}`;
      const handler = `${entry.name}.${route.name}`;
      const first = answering.get(key);
      if (first === undefined) {
        answering.set(key, handler);
        continue;
      }
      throw new FrameworkError(
        `${route.method} ${path} is answered by both ${first} and ${handler}.`,
        "EXP1009",
        {
          requestedBy: handler,
          why: "only the first would ever run, so the second's guards would never apply.",
          fix: "Change one path, or merge the two handlers.",
        },
      );
    }
  }

  // A guarded route needs to know who is calling (EXP1007).
  if (!authenticator) {
    for (const entry of controllers) {
      for (const route of entry.routes) {
        if (guardsFor(entry, route).length === 0) continue;
        throw new FrameworkError(
          `${route.method} ${joinPath(options.prefix ?? "", entry.prefix, route.path)} has guards, but createApp() was given no authenticate.`,
          "EXP1007",
          {
            requestedBy: `${entry.name}.${route.name}`,
            fix: "Pass createApp(..., { authenticate: YourAuthenticator }), a provider class with authenticate(request).",
          },
        );
      }
    }
  }

  // In development, a write route nobody guards is worth a word, when the
  // application authenticates at all: it is the mistake of adding an
  // endpoint and forgetting who may call it.
  if (
    authenticator &&
    !production &&
    (globalThis as { process?: { env?: Record<string, string | undefined> } })
      .process?.env?.EXPRESSOTS_DEV_WARNINGS !== "off"
  ) {
    const open = controllers.flatMap((entry) =>
      entry.routes
        .filter(
          (route) =>
            route.method !== "GET" &&
            !route.options.public &&
            guardsFor(entry, route).length === 0,
        )
        .map(
          (route) =>
            `${route.method} ${joinPath(options.prefix ?? "", entry.prefix, route.path)}`,
        ),
    );
    if (open.length > 0) {
      console.warn(
        `[expressots] These routes change data and no guard protects them: ${open.join(", ")}.\n` +
          "  Fix: add guards to the route, the controller or createApp(), or mark the route { public: true }.",
      );
    }
  }

  const router = micro<Env>({
    globalPrefix: options.prefix,
    environment: options.environment,
    maxBodySize: options.maxBodySize,
  });
  if (options.middleware?.length) router.use(...options.middleware);

  for (const entry of controllers) {
    const perRequest = controllerScope.get(entry) !== "application";
    // Frozen: a handler that keeps a caller's data on the controller would
    // hand it to the next caller, so that throws instead.
    const shared = perRequest
      ? undefined
      : Object.freeze(container.get(entry.provider.token));
    for (const route of entry.routes) {
      const {
        body,
        params,
        query,
        headers,
        status = 200,
        middleware = [],
      } = route.options;
      const guards = guardsFor(entry, route).map(guardOf);
      const interceptors = interceptorsFor(entry, route).map(interceptorOf);
      const routeInfo = Object.freeze({
        method: route.method,
        path: joinPath(options.prefix ?? "", entry.prefix, route.path),
        controller: entry.name,
        handler: route.name,
      });
      const run = (input: RouteInput): unknown => {
        const instance = perRequest
          ? container.get(entry.provider.token, new Map())
          : shared;
        const call = (): unknown =>
          route.call(instance, input as unknown as Input);
        let result: unknown;
        if (interceptors.length === 0) result = call();
        else {
          const context = Object.freeze({
            request: input.request,
            route: routeInfo,
            input: input as unknown as Readonly<Record<string, unknown>>,
            principal: input.principal,
          });
          const next = (index: number): Promise<unknown> =>
            index === interceptors.length
              ? Promise.resolve().then(call)
              : Promise.resolve(
                  interceptors[index].intercept(context, () => next(index + 1)),
                );
          result = next(0);
        }
        return status === 200
          ? result
          : withStatus(input.request, result, status);
      };
      const readsBody = body !== undefined || !BODYLESS.has(route.method);
      const checked = (
        request: Request,
        ctx: RouteContext<Env>,
        input: RouteInput,
      ): unknown => {
        // Each part is checked only where the route has a schema for it,
        // and with no promise where the schema answers at once.
        const errors: Array<FieldError> = [];
        const take = (part: Part, outcome: Checked): void => {
          if ("errors" in outcome) errors.push(...outcome.errors);
          else
            (input as unknown as Record<string, unknown>)[part] = outcome.value;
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
        if (headers) checkPart("headers", headers, input.headers);
        if (!readsBody) return afterParts();
        return ctx.body().then((value) => {
          if (body) checkPart("body", body, value);
          else input.body = value;
          return afterParts();
        });
      };
      // Guards first: authenticate once, then each guard in order; the first
      // refusal answers, before the schemas say anything about the route.
      // No promise is made where the authenticator and the guards answer at once.
      const afterGuards = (
        request: Request,
        ctx: RouteContext<Env>,
        input: RouteInput,
        context: { principal: Principal | undefined },
        from: number,
      ): unknown => {
        for (let index = from; index < guards.length; index++) {
          const verdict = guards[index].check(context as never);
          if (verdict instanceof Promise) {
            return verdict.then((allowed) =>
              allowed
                ? afterGuards(request, ctx, input, context, index + 1)
                : refusal(
                    request,
                    context.principal ? 403 : 401,
                    ctx.url.pathname,
                    scheme,
                  ),
            );
          }
          if (!verdict)
            return refusal(
              request,
              context.principal ? 403 : 401,
              ctx.url.pathname,
              scheme,
            );
        }
        return checked(request, ctx, input);
      };
      const withIdentity = (
        request: Request,
        ctx: RouteContext<Env>,
        input: RouteInput,
        identity: Identity | undefined,
      ): unknown => {
        const principal = identity ? principalOf(identity) : undefined;
        input.principal = principal;
        const context = {
          request,
          params: ctx.params,
          query: ctx.query,
          env: ctx.env,
          principal,
        };
        return afterGuards(request, ctx, input, context, 0);
      };
      const guarded = (
        request: Request,
        ctx: RouteContext<Env>,
        input: RouteInput,
      ): unknown => {
        const identity = (authenticator as Authenticator).authenticate(
          request,
          ctx.env,
        );
        return identity instanceof Promise
          ? identity.then((found) => withIdentity(request, ctx, input, found))
          : withIdentity(request, ctx, input, identity);
      };
      const handler = (request: Request, ctx: RouteContext<Env>): unknown => {
        const input = new RouteInput(request, ctx.env, ctx.params, ctx.query);
        const answer =
          guards.length === 0
            ? checked(request, ctx, input)
            : guarded(request, ctx, input);
        if (!hasListeners) return answer;
        // Deferred listeners outlive the response: on Workers through waitUntil.
        return Promise.resolve(answer).then((result) => {
          if (emitter.pending.size > 0)
            ctx.waitUntil(
              Promise.allSettled([...emitter.pending]).then(() => undefined),
            );
          return result;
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

  // The life cycle, as v4's IBootstrap and IShutdown: bootstrap() in the
  // order instances were made, which puts every dependency before what
  // needs it; shutdown() in reverse. Only what lives once per application.
  let starting: Promise<void> | undefined;
  let started = false;
  const start = (): Promise<void> =>
    (starting ??= (async (): Promise<void> => {
      for (const instance of container.created) {
        const hook = (instance as Partial<Bootstrap> | null)?.bootstrap;
        if (typeof hook === "function") await hook.call(instance);
      }
      started = true;
    })());
  const stop = async (): Promise<void> => {
    for (const instance of [...container.created].reverse()) {
      const hook = (instance as Partial<Shutdown> | null)?.shutdown;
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
          "[expressots] The application did not start: bootstrap() failed.",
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
          validates: (["body", "params", "query", "headers"] as const).filter(
            (part) => route.options[part],
          ),
          scope:
            controllerScope.get(entry) === "application"
              ? ("application" as const)
              : ("request" as const),
          guards: guardsFor(entry, route).map(labelOf),
          interceptors: interceptorsFor(entry, route).map(labelOf),
          public: route.options.public === true,
          ...(entry.source ? { source: entry.source } : {}),
        })),
      ),
      providers: [
        ...providers.values(),
        // Found by @provide() when first injected: no module lists them.
        ...container.provided.map((record) => ({ record, module: "provide" })),
      ]
        .filter(
          ({ record }) =>
            !controllers.some((entry) => entry.provider.token === record.token),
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
      ...(options.authenticate
        ? { authenticator: options.authenticate.name }
        : {}),
      listeners: [...listenerList],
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
