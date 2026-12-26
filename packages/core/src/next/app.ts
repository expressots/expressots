/**
 * `createApp()`: reads the records, builds the container once, registers
 * the routes on micro's router, and returns the application as a value.
 * No I/O happens here: side effects wait for `start()`, which `serve()`
 * calls before it listens.
 */

// For `new Error(message, { cause })`, which the CommonJS build's ES2021 lacks.
/// <reference lib="es2022.error" />

import {
  adapterHooks,
  adopt,
  answerTo,
  checkLimit,
  DIRECT,
  ENVIRONMENT,
  environmentOf,
  heldPromise,
  isPending,
  joinPath,
  log,
  micro,
  PROBLEM_JSON,
  type FetchHandler,
  type Middleware,
  type RouteContext,
} from "@expressots/micro";
import { FrameworkError } from "../diagnostics/framework-error.js";
import {
  CallerPrincipal,
  type Authenticator,
  type Guard,
  type GuardContext,
  type GuardInput,
  type Identity,
  type Principal,
} from "./auth.js";
import { Container, scopeOf } from "./container.js";
import { EventEmitter } from "./events.js";
import type { Interceptor, InterceptorInput } from "./interceptors.js";
import type { JsonSchema, SchemaConverter } from "./json-schema.js";
import type { Bootstrap, Shutdown } from "./lifecycle.js";
import { checkNames } from "./option-names.js";
import { problem } from "./problem.js";
import type {
  ControllerRecord,
  Input,
  ListenerRecord,
  Method,
  ModuleRecord,
  ProviderInput,
  ProviderRecord,
  Scope,
  SourceLocation,
} from "./records.js";
import {
  controllerRecords,
  inferredScope,
  listenerRecords,
  providerRecord,
  provideScopes,
} from "./registry.js";
import {
  take,
  validationResponse,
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
  /**
   * As micro's: decides what an error response tells. Defaults to `NODE_ENV`;
   * unset, that is production on Workers and Lambda and development elsewhere.
   * Why the application did not start is sent only when this, or `NODE_ENV`,
   * says `"development"`.
   */
  environment?: string;
  /** The largest body read, in bytes, as micro's, unless a route names its own. Defaults to 1 MiB. */
  maxBodySize?: number;
  /** Providers that replace the modules' own for the same token: for tests. */
  overrides?: ReadonlyArray<ProviderInput>;
  /**
   * Says who is calling, on routes with guards: a function, or a provider
   * class the container creates. A guarded route needs one (EXP1007).
   *
   * The function is {@link Authenticator.authenticate}: it gives the caller,
   * or `undefined` for none, at once or as a promise. Write it as an arrow
   * function: a `function` that has no parameter or says `this` may be a
   * class compiled to ES5, and stops the start (EXP1007).
   *
   * Write a class that implements {@link Authenticator} for either of these:
   *
   * - A provider. `inject()` in the function throws during the request, which
   *   answers 500: "inject(UserRepository) was called outside the
   *   application." (EXP1005).
   * - Another scheme than `Bearer` in a 401's `WWW-Authenticate`: the class
   *   has `scheme`.
   *
   * @example
   * ```typescript
   * export const app = createApp([UserModule], {
   *   authenticate: (request) => {
   *     const user = USERS.get(request.headers.get("x-api-key") ?? "");
   *     return user && { details: user, roles: user.roles };
   *   },
   * });
   * ```
   */
  authenticate?: Class<Authenticator> | Authenticator["authenticate"];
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
  /** The application's `maxBodySize`, which a route's own replaces. */
  maxBodySize?: number;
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
    /** With `describe({ schemas: jsonSchemaOf })`: what each schema accepts. */
    schemas?: Partial<Record<Part, JsonSchema>>;
    scope: "application" | "request";
    /** Every guard that runs, the application's and the controller's first. */
    guards: Array<string>;
    /** Every interceptor around the handler, outermost first. */
    interceptors: Array<string>;
    /** Marked `public: true`: the application's guards do not apply. */
    public: boolean;
    /** The route's own limit, in bytes, where it names one. */
    maxBodySize?: number;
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
  /** The class or function named in `authenticate`, if any. A function with no name is `authenticate`. */
  authenticator?: string;
  /** What a 401 says in `WWW-Authenticate`: the authenticator's `scheme`. */
  scheme: string;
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
  /**
   * The application as data. With `{ schemas: jsonSchemaOf }`, each route
   * also has the JSON Schema of every part it checks. The converter is
   * passed in so that only a bundle that imports it carries it. A schema
   * holds the values written in it, defaults and enums: never answer a
   * request with this if one of them comes from the environment.
   */
  describe(options?: { schemas?: SchemaConverter }): AppDescription;
  /** Run the providers' `bootstrap()`, once, dependencies first. `serve()` calls it before listening. */
  start(): Promise<void>;
  /**
   * Run the `shutdown()` of every provider the start got past, in reverse and
   * once, however often this is called. One whose `bootstrap()` failed or never
   * ran is left out. One that throws does not keep the others from stopping:
   * this then rejects, naming each that failed, with the first error as `cause`.
   *
   * During the start, the `bootstrap()` that is running ends, no other is
   * called, `start()` rejects, and what had started stops. (So a `bootstrap()`
   * must not wait for this.) Before any start there is nothing to stop, and the
   * application does not start any more. `serve()` calls this when the server
   * closes, and `createTestApp()`, which always starts the application, at its
   * cleanup.
   */
  stop(): Promise<void>;
}

/**
 * How `createTestApp()` makes the same application again and reads its
 * providers. A function, so printing an application shows no provider's value.
 */
const PARTS = Symbol.for("expressots.next.parts");

/** What a route can check, in the order `describe()` lists it. */
const PART_NAMES = ["body", "params", "query", "headers"] as const;

/** Every option of a route, for {@link checkNames}. */
const ROUTE_NAMES = [
  ...PART_NAMES,
  "status",
  "middleware",
  "maxBodySize",
  "guards",
  "interceptors",
  "public",
] as const;

/** Every option of `createApp()`. */
const APP_NAMES = [
  "prefix",
  "middleware",
  "environment",
  "maxBodySize",
  "overrides",
  "authenticate",
  "guards",
  "interceptors",
] as const;

/** A request's headers as a plain object, names in lower case. */
function headersOf(request: Request): Record<string, string> {
  const out = Object.create(null) as Record<string, string>;
  request.headers.forEach((value, key) => {
    out[key] = value;
  });
  return out;
}

/**
 * The `Cookie` header as an object: the first value of a name wins. RFC 6265
 * puts "; " between two cookies, so only that goes, and a name stays as sent:
 * `trim()` would take off any Unicode space, which is part of the name.
 */
function cookiesOf(header: string | null): Record<string, string> {
  const out = Object.create(null) as Record<string, string>;
  for (const pair of header?.split(/; */) ?? []) {
    const eq = pair.indexOf("=");
    const name = pair.slice(0, eq);
    if (eq < 1 || name in out) continue;
    let value = pair
      .slice(eq + 1)
      .trim()
      .replace(/^"(.*)"$/s, "$1");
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
  // `declare`: the constructor sets these, so each is written once, not twice.
  declare readonly request: Request;
  declare readonly env: unknown;
  declare params: unknown;
  declare query: unknown;
  body: unknown = undefined;
  principal: Principal | undefined = undefined;
  [HEADERS]: [Record<string, string>] | undefined = undefined;
  [COOKIES]: Record<string, string> | undefined = undefined;
  constructor(request: Request, env: unknown, params: unknown, query: unknown) {
    this.request = request;
    this.env = env;
    this.params = params;
    this.query = query;
  }
  // In an array: what a schema gave counts, `undefined` too.
  get headers(): Record<string, string> {
    return (this[HEADERS] ??= [headersOf(this.request)])[0];
  }
  set headers(value: Record<string, string>) {
    this[HEADERS] = [value];
  }
  get cookies(): Record<string, string> {
    return (this[COOKIES] ??= cookiesOf(this.request.headers.get("cookie")));
  }
}

/**
 * A refusal by a guard: 401 with no caller, 403 with one. It never says
 * why, and no cache keeps it. Written as micro writes a handler's value
 * where it can, so a refusal costs no more than an answer.
 */
function refusal(
  { request, principal }: GuardContext,
  instance: string,
  scheme: string,
): Response {
  const hooks = adapterHooks(request);
  const headers: Record<string, string> = {
    "content-type": PROBLEM_JSON,
    "cache-control": "no-store",
  };
  if (principal)
    return problem(
      "forbidden",
      "Forbidden",
      403,
      "The caller is not allowed to do this.",
      instance,
      "EXP2006",
      undefined,
      headers,
      hooks,
    );
  headers["www-authenticate"] = scheme;
  return problem(
    "unauthorized",
    "Unauthorized",
    401,
    "This route needs an authenticated caller.",
    instance,
    "EXP2005",
    undefined,
    headers,
    hooks,
  );
}

/**
 * Whether requests that share `value` could change it: a `Map`, a `Set`, or
 * an array or plain object that is not frozen all the way down. What is in
 * `known` is passed over: what the container made, whose state is its own.
 * So is any other class's instance, which nothing here can judge.
 */
function isMutable(value: unknown, known: Set<unknown>): boolean {
  if (!value || known.has(value)) return false;
  known.add(value);
  return (
    value instanceof Map ||
    value instanceof Set ||
    ([Object, Array, undefined].includes(value.constructor as never) &&
      !(
        Object.isFrozen(value) &&
        !Object.values(value).some((item) => isMutable(item, known))
      ))
  );
}

/**
 * What {@link createApp} lists. A type cannot tell a class with `@controller`
 * from another one whose constructor takes nothing: that shows at the start.
 */
type AppEntry = ModuleRecord | ControllerRecord | Class;

/**
 * Make an application from its modules, and from controllers that need none:
 * classes with `@controller`, or records from `defineController`. Those are in
 * the module `createApp` of `describe()`.
 *
 * @example
 * ```typescript
 * export const app = createApp([UserModule, HealthController], { prefix: "/api" });
 * await serve(app, { port: 3000 }); // from @expressots/micro/node
 * ```
 * @throws FrameworkError with its code, when the wiring is wrong: nothing
 *   provides a dependency (EXP1001), a singleton injects a request-scoped
 *   provider (EXP1003), a cycle (EXP1004), a token provided twice (EXP1006),
 *   a controller field every request would share and could change (EXP1010),
 *   something listed that is no module and no controller (EXP4006).
 * @public API
 */
export function createApp<Env = unknown>(
  root: AppEntry | ReadonlyArray<AppEntry>,
  options: CreateAppOptions = {},
): App<Env> {
  checkNames(options, APP_NAMES, "createApp()");
  const { environment, middleware: outer = [] } = options;
  // Modules in the order their providers are listed: imports first, each once.
  const modules: Array<ModuleRecord> = [];
  const visiting = new Set<unknown>();
  // In the order of the list, each once: of two routes that match a request,
  // the first answers.
  const controllers = new Set<ControllerRecord>();
  const items = [root].flat() as Array<ModuleRecord>;
  // The module of a list: it imports the modules and has the controllers.
  const own = {
    name: "createApp",
    controllers: [] as Array<ControllerRecord>,
    providers: [],
    imports: items.filter((entry) => entry?.imports),
  };
  const visit = (item: ModuleRecord): void => {
    // Plain JavaScript can list anything, and an import cycle lists undefined.
    const entry = (controllerRecords.get(item) ?? item) as
      (ModuleRecord & ControllerRecord & { provide?: Token }) | undefined;
    if (visiting.has(entry)) return;
    visiting.add(entry);
    if (entry?.imports) {
      entry.imports.forEach(visit);
      modules.push(entry);
      entry.controllers.forEach((each) => controllers.add(each));
    } else if (entry?.routes) {
      own.controllers.push(entry);
      controllers.add(entry);
    } else {
      throw new FrameworkError(
        `createApp() lists controllers and modules, not ${entry && nameOf(entry.provide ?? entry)}.`,
        "EXP4006",
        {
          fix: "Mark it with @controller(), or list it in a createModule([...]).",
        },
      );
    }
  };
  items.forEach(visit);
  if (!modules.includes(root as ModuleRecord)) modules.push(own);
  const { process } = globalThis as {
    process?: { env?: Record<string, string | undefined> };
  };
  const production = environmentOf(environment) === "production";

  // Providers by token, each listed once, with the module that lists it.
  const providers = new Map<
    Token,
    { record: ProviderRecord; module: string }
  >();
  const container = new Container();
  const list = (record: ProviderRecord, module: string): void => {
    providers.set(record.token, { record, module });
    container.records.set(record.token, record);
  };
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
      list(provider, record.name);
    }
    for (const entry of record.controllers) {
      // A controller whose scope was not given starts per request, and
      // is settled below, once what it injects is known.
      list(
        inferredScope.has(entry)
          ? { ...entry.provider, scope: "request" }
          : entry.provider,
        record.name,
      );
    }
  }
  for (const override of options.overrides ?? []) {
    const record = providerRecord(override);
    list(record, providers.get(record.token)?.module ?? "overrides");
  }

  // Guards, interceptors and the authenticator given as classes are
  // provided by createApp itself: no module has to list them.
  // They are made once, at start, so they cannot be made per request.
  //
  // `authenticate` may be a plain function. It becomes what a class gives,
  // here and once: from now on it is an authenticator like any other. Nothing
  // given is run to tell the two apart. A class is known by its decorator, by
  // the method on its prototype, or by its source. What is left is a function,
  // but for two kinds, which get no authenticator, so that a guarded route
  // stops the start (EXP1007):
  // - a `function` with no parameter or with `this`: it may be a constructor
  //   compiled to ES5, or a bound one, whose source is `function () {...}`;
  // - a generator: its result, an object, would pass for a caller.
  const authenticate = options.authenticate as Class<Authenticator> | undefined;
  const provideClasses = (
    from: Pick<CreateAppOptions, "authenticate" | "guards" | "interceptors">,
    owner: string,
  ): void => {
    for (const cls of [
      from.authenticate,
      ...(from.guards ?? []),
      ...(from.interceptors ?? []),
    ] as Array<Class>) {
      if (typeof cls !== "function" || providers.has(cls)) continue;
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

      list(
        {
          token: cls,
          useClass: cls,
          scope,
          ...(cls === authenticate &&
            !provideScopes.has(cls) &&
            !cls.prototype?.authenticate &&
            !/^class/.test(cls as unknown as string) && {
              useValue: !/^[a-z ]*\*|^function([^(]*\(\)|.*\bthis)/s.test(
                cls as unknown as string,
              ) && { authenticate },
            }),
        },
        owner,
      );
    }
  };
  provideClasses(options, "createApp");
  for (const entry of controllers) {
    provideClasses(entry, entry.name);
    entry.check?.();
    for (const route of entry.routes) provideClasses(route.options, entry.name);
  }
  // The emitter every application has, and the data-style listeners' dependencies.
  const emitter = new EventEmitter(environment);
  if (!providers.has(EventEmitter))
    list({ token: EventEmitter, useValue: emitter }, "createApp");
  const dataListeners = modules.flatMap(({ listeners = [] }) => listeners);
  for (const { deps } of dataListeners) if (deps) list(deps, "listeners");

  // Wire everything now, so a mistake stops the start. Constructors only
  // wire (rule 3), which is what makes this safe to do without I/O.
  for (const { record } of providers.values()) {
    if (scopeOf(record) === "application") container.get(record.token);
  }
  // Each request-scoped controller is made once on a trial request, so a
  // missing provider or a cycle under it shows now, not on a request. One
  // whose scope was not given, and that injects nothing made per request,
  // then lives once per application, as most do.
  const perRequest = new Set<ControllerRecord>();
  for (const entry of controllers) {
    const inferred = inferredScope.has(entry);
    if (!inferred && scopeOf(entry.provider) === "application") continue;
    const frame = new Map();
    container.get(entry.provider.token, frame);
    if (inferred && frame.size === 1) {
      list(entry.provider, providers.get(entry.provider.token)!.module);
    } else perRequest.add(entry);
  }

  // Listeners: found on the providers, subscribed to the instances made above.
  const listenerList: Array<{
    event: string;
    listener: string;
    priority: number;
  }> = [];
  const subscribe = (listener: ListenerRecord, target: unknown): void => {
    const { name, priority } = listener;
    emitter.subscribe(listener.event, {
      name,
      priority,
      run(event) {
        return listener.call(target, event);
      },
    });
    listenerList.push({ event: listener.event.name, listener: name, priority });
  };
  for (const { record } of providers.values()) {
    if (!("useClass" in record)) continue;
    for (const listener of listenerRecords.get(record.useClass) ?? []) {
      const { name } = record.useClass;
      if (record.scope !== "application")
        throw new FrameworkError(
          `${name} handles events (@onEvent) but is created per ${record.scope === "request" ? "request" : "injection"}.`,
          "EXP1008",
          {
            fix: `Use @provideSingleton() on ${name}, or leave @provide() off: @onEvent alone makes it once per application.`,
          },
        );
      subscribe(listener, container.get(record.token));
    }
  }
  for (const listener of dataListeners)
    subscribe(
      listener,
      listener.deps ? container.get(listener.deps.token) : undefined,
    );
  listenerList.sort((a, b) => a.priority - b.priority);
  // Deferred listeners outlive the response: on Workers through waitUntil.
  // A request waits for the runs no request waited for when it began, and for
  // what those defer in turn. A run cannot tell whose it is, so of two requests
  // answered at the same time both wait: on Workers a run ends with its own
  // request. One run at a time, so waiting for many takes no more memory than
  // for one. `awaited` is the first run nobody waits for yet.
  let awaited = 0;
  const settle = async (run: number): Promise<void> => {
    const end = (awaited = emitter.deferred);
    while (run < end) await emitter.pending.get(run++);
    if (awaited < emitter.deferred) await settle(run);
  };

  /** A guard or interceptor as listed, or the instance of its class. */
  const made = <T>(input: T | Class<T>): T =>
    typeof input === "function"
      ? container.get(input as Token<T>)
      : (input as T);
  const authenticator = authenticate && container.get(authenticate);
  const authenticatorName =
    authenticate && (authenticate.name || "authenticate");
  const scheme = authenticator?.scheme ?? "Bearer";

  // Every route, with its whole path as a caller writes it, and the guards
  // and interceptors that run, the application's and the controller's first.
  const routes = [...controllers].flatMap((entry) =>
    entry.routes.map((route) => {
      const { options: own } = route;
      const path = joinPath(
        options.prefix ?? "",
        `${entry.prefix}/${route.path}`,
      );
      const handler = `${entry.name}.${route.name}`;
      checkNames(own, ROUTE_NAMES, `${route.method} ${path} (${handler})`);
      return {
        entry,
        route,
        path,
        handler,
        // The same object or class runs once, however often it is listed.
        // Never told by name: two guards may share one and check differently.
        guards: [
          ...new Set<GuardInput>([
            ...(own.public ? [] : (options.guards ?? [])),
            ...(entry.guards ?? []),
            ...(own.guards ?? []),
          ]),
        ],
        interceptors: [
          ...(options.interceptors ?? []),
          ...(entry.interceptors ?? []),
          ...(own.interceptors ?? []),
        ],
      };
    }),
  );

  // Two routes that answer the same request (EXP1009). The router would
  // keep both and serve the first, silently: a guarded route could hide
  // behind a public one. Parameter names do not matter to the match, so
  // `/users/:id` and `/users/:userId` are the same route.
  const answering = new Map<string, string>();
  for (const { route, path, handler, guards } of routes) {
    const key = `${route.method} ${path.replace(/:[^/]+/g, ":")}`;
    const first = answering.get(key);
    if (first !== undefined)
      throw new FrameworkError(
        `${route.method} ${path} is answered by both ${first} and ${handler}.`,
        "EXP1009",
        {
          requestedBy: handler,
          why: "only the first would ever run, so the second's guards would never apply.",
          fix: "Change one path, or merge the two handlers.",
        },
      );
    answering.set(key, handler);

    // A guarded route needs to know who is calling (EXP1007).
    if (!authenticator?.authenticate && guards.length > 0)
      throw new FrameworkError(
        `${route.method} ${path} has guards, but createApp() has no authenticate it can use.`,
        "EXP1007",
        {
          requestedBy: handler,
          fix: "Pass authenticate: (request) => ..., or a @provideSingleton() class with authenticate(request).",
        },
      );
  }

  // Warnings are for development. The one about roles comes once.
  let quiet = production || process?.env?.EXPRESSOTS_DEV_WARNINGS === "off";

  // A write route nobody guards is worth a word, when the application
  // authenticates at all: it is the mistake of adding an endpoint and
  // forgetting who may call it.
  if (authenticator && !quiet) {
    const open = routes.flatMap(({ route, path, guards }) =>
      route.method !== "GET" && !route.options.public && guards.length === 0
        ? `${route.method} ${path}`
        : [],
    );
    if (open.length > 0) {
      console.warn(
        `[expressots] These routes change data and no guard protects them: ${open.join(", ")}.\n` +
          "  Fix: add guards to the route, the controller or createApp(), or mark the route { public: true }.",
      );
    }
  }

  const router = micro<Env>({
    ...options,
    globalPrefix: options.prefix,
  });
  if (outer.length > 0) router.use(...outer);

  const known = new Set(container.singletons.values());
  for (const entry of controllers) {
    // Frozen: a handler that keeps a caller's data on the controller would
    // hand it to the next caller, so that throws instead. A freeze is one
    // level deep, so a field that holds a collection stops the start.
    const ownInstance = perRequest.has(entry);
    const shared = ownInstance
      ? undefined
      : Object.freeze(container.get(entry.provider.token));
    for (const [field, value] of Object.entries(shared ?? {})) {
      if (isMutable(value, known))
        throw new FrameworkError(
          `${entry.name}.${field} can change, and every request shares it.`,
          "EXP1010",
          {
            requestedBy: entry.name,
            why: "one caller's data would reach the next.",
            fix: "Use a local variable, a @provideSingleton() provider, or Object.freeze() for a constant.",
          },
        );
    }
    for (const { route, path, ...uses } of routes) {
      if (uses.entry !== entry) continue;
      const { body, maxBodySize, status, middleware = [] } = route.options;
      if (maxBodySize !== undefined)
        checkLimit(maxBodySize, 1, `${route.method} ${path} (${uses.handler})`);
      const parts = PART_NAMES.slice(1).filter((part) => route.options[part]);
      const guards = uses.guards.map(made<Guard>);
      const interceptors = uses.interceptors.map(made<Interceptor>);
      const routeInfo = Object.freeze({
        method: route.method,
        path,
        controller: entry.name,
        handler: route.name,
      });
      const run = (input: RouteInput): unknown => {
        const instance = ownInstance
          ? container.get(entry.provider.token, new Map())
          : shared;
        let result: unknown;
        if (interceptors.length === 0)
          result = route.call(instance, input as unknown as Input);
        else {
          const context = Object.freeze({
            request: input.request,
            route: routeInfo,
            input: input as unknown as Readonly<Record<string, unknown>>,
            principal: input.principal,
          });
          const next = (index: number): Promise<unknown> =>
            index === interceptors.length
              ? Promise.resolve().then(() =>
                  route.call(instance, input as unknown as Input),
                )
              : adopt(
                  interceptors[index].intercept(context, () =>
                    heldPromise(next(index + 1)),
                  ),
                );
          result = next(0);
        }
        return status === undefined
          ? result
          : answerTo(result, adapterHooks(input.request), status);
      };
      const readsBody = body !== undefined || route.method !== "GET";
      const checked = (ctx: RouteContext<Env>, input: RouteInput): unknown => {
        // Each part is checked only where the route has a schema for it,
        // and with no promise where the schema answers at once.
        const errors: Array<FieldError> = [];
        const pending: Array<Promise<void>> = [];
        const finish = (): unknown =>
          pending.length > 0
            ? Promise.all(pending.splice(0)).then(finish)
            : errors.length > 0
              ? validationResponse(errors, ctx.url.pathname)
              : run(input);
        for (const part of parts)
          take(
            route.options[part]!["~standard"].validate(input[part]),
            input,
            part,
            errors,
            pending,
          );
        if (!readsBody) return finish();
        return ctx.body().then((value) => {
          input.body = value;
          if (body)
            take(
              body["~standard"].validate(value),
              input,
              "body",
              errors,
              pending,
            );
          return finish();
        });
      };
      // Guards first: authenticate once, then each guard in order; the first
      // refusal answers, before the schemas say anything about the route.
      // No promise is made where the authenticator and the guards answer at once.
      // Only `true` lets a caller through. What is no boolean is awaited, so
      // that a promise of another realm or library counts for what it gives.
      const afterGuards = (
        ctx: RouteContext<Env>,
        input: RouteInput,
        context: GuardContext,
        from: number,
      ): unknown => {
        for (let index = from; index < guards.length; index++) {
          const verdict = guards[index].check(context);
          if (verdict === true) continue;
          return verdict
            ? adopt(verdict).then((allowed) =>
                allowed === true
                  ? afterGuards(ctx, input, context, index + 1)
                  : refusal(context, ctx.url.pathname, scheme),
              )
            : refusal(context, ctx.url.pathname, scheme);
        }
        return checked(ctx, input);
      };
      const identify = (
        ctx: RouteContext<Env>,
        input: RouteInput,
        identity: unknown,
      ): unknown => {
        if (isPending(identity))
          return adopt(identity).then((found) => identify(ctx, input, found));
        // Only an object says who is calling: `true` or a string is no caller.
        let principal: Principal | undefined;
        if (identity && typeof identity === "object") {
          // One without `details` is a mistake: `{}`, a Response, a bare user.
          // So is an error, which has to be thrown: an AppError has `details`.
          if (!("details" in identity) || identity instanceof Error)
            throw new FrameworkError(
              `${authenticatorName} gave an Error or no details.`,
              "EXP4016",
              {
                why: "that is no caller.",
                fix: "Return { details, roles }, or undefined for no caller.",
              },
            );
          principal = new CallerPrincipal(identity as Identity);
          if (
            !quiet &&
            (identity as Identity).roles &&
            (identity as Identity).roles !== principal.roles
          ) {
            quiet = true;
            console.warn(
              `[expressots] ${authenticatorName} gave roles that are no array.\n` +
                "  Fix: return an array.",
            );
          }
        }
        input.principal = principal;
        const context = {
          request: input.request,
          params: ctx.params,
          query: ctx.query,
          env: ctx.env,
          principal,
        };
        return afterGuards(ctx, input, context, 0);
      };
      const handler = (request: Request, ctx: RouteContext<Env>): unknown => {
        const input = new RouteInput(request, ctx.env, ctx.params, ctx.query);
        return guards.length === 0
          ? checked(ctx, input)
          : identify(ctx, input, authenticator!.authenticate(request, ctx.env));
      };
      (
        router[route.method.toLowerCase() as "get"] as (
          path: string,
          ...handlers: Array<unknown>
        ) => unknown
      )(
        `${entry.prefix}/${route.path}`,
        ...middleware,
        Object.assign(
          listenerList.length === 0
            ? handler
            : async (
                request: Request,
                ctx: RouteContext<Env>,
              ): Promise<unknown> => {
                const first = awaited;
                try {
                  return await adopt(handler(request, ctx));
                } finally {
                  if (first < emitter.deferred) ctx.waitUntil(settle(first));
                }
              },
          { maxBodySize },
        ),
      );
    }
  }

  // The life cycle, as v4's IBootstrap and IShutdown: bootstrap() in the
  // order instances were made, which puts every dependency before what
  // needs it; shutdown() in reverse. Only what lives once per application, and
  // once for an instance two tokens name: an alias, or one value listed twice.
  const finished = new Map<Partial<Shutdown> | null, Token>();
  let starting: Promise<void> | undefined;
  let stopping: Promise<void> | undefined;
  let started = false;
  const start = (): Promise<void> =>
    (starting ??= (async (): Promise<void> => {
      for (const [token, instance] of container.singletons as Map<
        Token,
        Partial<Bootstrap & Shutdown> | null
      >) {
        // serve() of @expressots/micro/node knows this text: it is no failure.
        if (stopping) throw new Error("stop() was called.");
        if (finished.has(instance)) continue;
        if (typeof instance?.bootstrap === "function")
          await instance.bootstrap();
        finished.set(instance, token);
      }
      started = true;
    })());

  // What answers once bootstrap() has failed: the application's middleware,
  // so a browser can read the answer, around a 503.
  let down: FetchHandler<Env> | undefined;
  const handler: FetchHandler<Env> = (request, env, ctx) =>
    started
      ? router.handler(request, env, ctx)
      : start().then(
          () => router.handler(request, env, ctx),
          (error) => {
            if (!down) {
              log(
                environment,
                "error",
                "The application did not start: bootstrap() failed",
                { error },
              );
              // The error often quotes a connection string, so it is sent only
              // where someone said "development": an unset NODE_ENV is a guess.
              const detail =
                (environment || process?.env?.NODE_ENV) === "development"
                  ? `: ${error instanceof Error ? error.message : String(error)}`
                  : ". The error is in its log.";
              down = micro<Env>({ environment }).use(
                ...outer,
                (_request, ctx) =>
                  problem(
                    undefined,
                    "Service Unavailable",
                    503,
                    `The application did not start${detail}`,
                    ctx.url.pathname,
                    "EXP4003",
                  ),
              ).handler;
            }
            return down(request, env, ctx);
          },
        );

  const direct = DIRECT.get(router.handler)!;
  DIRECT.set(handler, (request, env, ctx) =>
    (started ? direct : (handler as typeof direct))(request, env, ctx),
  );

  return Object.freeze({
    handler: Object.assign(handler, { [ENVIRONMENT]: environment }),
    routes: router.routes,
    // A provider of the module "provide" was found by `@provide()` when first
    // injected: no module lists it.
    describe({ schemas }: { schemas?: SchemaConverter } = {}): AppDescription {
      return {
        version: 1,
        prefix: options.prefix ?? "",
        maxBodySize: options.maxBodySize,
        modules: modules.map((record) => ({
          name: record.name,
          controllers: record.controllers.map(nameOf),
          providers: record.providers.map((provider) => nameOf(provider.token)),
          imports: record.imports.map(nameOf),
          source: record.source,
        })),
        routes: routes.map(({ entry, route, path, guards, interceptors }) => {
          const { options: own } = route;
          const validates = PART_NAMES.filter((part) => own[part]);
          return {
            method: route.method,
            path,
            controller: entry.name,
            handler: route.name,
            status: own.status ?? 200,
            validates,
            scope: perRequest.has(entry) ? "request" : "application",
            guards: guards.map(nameOf),
            interceptors: interceptors.map(nameOf),
            public: own.public === true,
            ...(schemas && {
              schemas: Object.fromEntries(
                validates.map((part) => [part, schemas(own[part]!)]),
              ),
            }),
            maxBodySize: own.maxBodySize,
            source: entry.source,
          };
        }),
        providers: [
          ...providers.values(),
          ...container.provided.map((record) => ({
            record,
            module: "provide",
          })),
        ]
          .filter(
            ({ record }) =>
              ![...controllers].some(
                (entry) => entry.provider.token === record.token,
              ),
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
        edges: [...container.edges.values()],
        authenticator: authenticatorName,
        scheme,
        listeners: [...listenerList],
        middleware: outer.map(nameOf),
      };
    },
    start,
    stop() {
      return (stopping ??= (async (): Promise<void> => {
        // Read a tick later: a bootstrap() that calls this may run before
        // `starting` is set. Who called start() has its error.
        await Promise.resolve()
          .then(() => starting)
          .catch(() => {});
        // What no request waits for, as it was deferred outside of one, may
        // still need what shutdown() closes. What was handed over has had its
        // time: one that never ends must not keep shutdown() from running.
        await settle(awaited);
        const failed: Array<string> = [];
        let cause: unknown;
        for (const [instance, token] of [...finished].reverse()) {
          try {
            if (typeof instance?.shutdown === "function")
              await instance.shutdown();
          } catch (error) {
            cause ??= error;
            failed.push(nameOf(token));
          }
        }
        if (failed.length > 0)
          throw new Error(`shutdown() failed: ${failed.join(", ")}.`, {
            cause,
          });
      })());
    },
    [PARTS]: () => ({ container, createApp, root, options }),
  });
}
