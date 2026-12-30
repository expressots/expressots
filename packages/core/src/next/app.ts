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
  compilePath,
  encodePath,
  ENVIRONMENT,
  environmentOf,
  heldPromise,
  isPending,
  joinPath,
  log,
  uncheckedMicro as micro,
  toResponse,
  type FetchHandler,
  type Middleware,
  type RouteContext,
} from "@expressots/micro";
import {
  CallerPrincipal,
  type Authenticator,
  type Guard,
  type GuardContext,
  type GuardInput,
  type Identity,
  type Principal,
} from "./auth.js";
import { Container } from "./container.js";
import { EventEmitter } from "./events.js";
import {
  adviceFor,
  cannotTake,
  checkNames,
  fail,
  PART_NAMES,
  type Advice,
} from "./option-names.js";
import type {
  Interceptor,
  InterceptorContext,
  InterceptorInput,
} from "./interceptors.js";
import type { JsonSchema, SchemaConverter } from "./json-schema.js";
import type { Bootstrap, Shutdown } from "./lifecycle.js";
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
   * As micro's: decides what an error response tells. Defaults to `NODE_ENV`,
   * and to `"production"` where that is not set. Why the application did not
   * start is sent only in `"development"`.
   */
  environment?: string;
  /** The largest body read, in bytes, as micro's, unless a route names its own. Defaults to 1 MiB. */
  maxBodySize?: number;
  /** Providers that replace the modules' own for the same token: for tests. */
  overrides?: ReadonlyArray<ProviderInput>;
  /**
   * Says who is calling, on routes with guards: a provider class the
   * container creates. A guarded route needs one, and anything else given
   * here, such as a plain function, stops the start (EXP1007).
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
    /**
     * The route's own, else 200. A route that names none answers 204 when its
     * handler returns nothing, which only a request shows.
     */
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
  /** The class named in `authenticate`, if any. */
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
 * `headers` is kept in an array: what a schema gave counts, `undefined` too.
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
  get headers(): Record<string, string> {
    if (!this[HEADERS]) {
      const out = (this.headers = Object.create(null) as Record<
        string,
        string
      >);
      this.request.headers.forEach((value, key) => {
        out[key] = value;
      });
    }
    return this[HEADERS]![0];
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
  return problem(
    principal ? "forbidden" : "unauthorized",
    principal ? "Forbidden" : "Unauthorized",
    principal ? 403 : 401,
    principal
      ? "The caller is not allowed to do this."
      : "This route needs an authenticated caller.",
    instance,
    principal ? "EXP2006" : "EXP2005",
    undefined,
    scheme,
    adapterHooks(request),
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
 * Make an application from its modules. A list of them is the module
 * `createApp` of `describe()`, which imports each.
 *
 * @example
 * ```typescript
 * export const app = createApp([UserModule, AdminModule], { prefix: "/api" });
 * await serve(app, { port: 3000 }); // from @expressots/micro/node
 * ```
 * @throws FrameworkError with its code, when the wiring is wrong: nothing
 *   provides a dependency (EXP1001), a singleton injects a request-scoped
 *   provider (EXP1003), a cycle (EXP1004), a token provided twice (EXP1006),
 *   a controller field every request would share and could change (EXP1010),
 *   something listed that is no module (EXP4006).
 * @public API
 */
export function createApp<Env = unknown>(
  root: ModuleRecord | ReadonlyArray<ModuleRecord>,
  options: CreateAppOptions = {},
): App<Env> {
  checkNames(options, APP_NAMES, "createApp()");
  const { environment, middleware: outer = [] } = options;
  // Modules in the order their providers are listed: imports first, each once.
  const modules: Array<ModuleRecord> = [];
  const visiting = new Set<ModuleRecord>();
  // In the order of the list, each once: of two routes that match a request,
  // the first answers.
  const controllers = new Set<ControllerRecord>();
  const visit = (record: ModuleRecord, index = 0): void => {
    if (visiting.has(record)) return;
    visiting.add(record);
    // Plain JavaScript can list anything, and an import cycle lists undefined.
    const entry = record as ModuleRecord | undefined;
    if (!entry?.imports)
      throw fail(
        "EXP4006",
        "createApp()",
        cannotTake(entry, `entry ${index + 1}`),
        adviceFor(
          entry,
          "it is no module.",
          "List it in a createModule([...]).",
        ),
      );
    entry.imports.forEach(visit);
    modules.push(entry);
    entry.controllers.forEach((each) => controllers.add(each));
  };
  // A list is a module of its own.
  visit(
    Array.isArray(root)
      ? {
          name: "createApp",
          controllers: [],
          providers: [],
          imports: root as ReadonlyArray<ModuleRecord>,
        }
      : (root as ModuleRecord),
  );
  const { process } = globalThis as {
    process?: { env?: Record<string, string | undefined> };
  };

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
        throw fail("EXP1006", record.name, `provides ${name} again`, [
          `${listed.module} already does.`,
          "List it once.",
        ]);
      }
      list(provider, record.name);
    }
    for (const entry of record.controllers) {
      // A controller whose scope was not given starts per request, and
      // is settled below, once what it injects is known.
      list(
        inferredScope.has(entry)
          ? ({ ...entry.provider, scope: "request" } as ProviderRecord)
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
        throw fail(
          "EXP1003",
          owner,
          `cannot use ${cls.name}, which is created per request`,
          [
            "one serves every request.",
            `Mark ${cls.name} with @provideSingleton(), or remove its decorator.`,
          ],
        );
      }

      list(
        {
          token: cls,
          useClass: cls,
          scope,
        },
        owner,
      );
    }
  };
  const noCaller: Advice = [
    "a guard asks who is calling.",
    "Pass a @provideSingleton() class, not an instance, with authenticate(request).",
  ];
  // 4.6.1 to 4.6.4 took a plain function here. `new` would call it, or fail
  // with no reason given: what no decorator, method or source shows to be a
  // class is not created.
  const { authenticate } = options;
  if (
    authenticate &&
    !providers.has(authenticate) &&
    !provideScopes.has(authenticate) &&
    !authenticate.prototype?.authenticate &&
    !/^class[\s{]/.test(authenticate as unknown as string)
  )
    throw fail(
      "EXP1007",
      "createApp()",
      "has an authenticate that is no class",
      noCaller,
    );
  provideClasses(options, "createApp");
  // Every route, with its whole path as a caller writes it, and the guards
  // and interceptors that run, the application's and the controller's first.
  // Its options are checked before anything reads them.
  const routes = [...controllers].flatMap((entry) => {
    entry.check?.();
    return entry.routes.map((route) => {
      const { options: own } = route;
      const path = joinPath(
        options.prefix ?? "",
        `${entry.prefix}/${route.path}`,
      );
      const owner = `${route.method} ${path} (${entry.name}.${route.name})`;
      checkNames(own, ROUTE_NAMES, owner);
      // The same object or class runs once, however often it is listed.
      // Never told by name: two guards may share one and check differently.
      // Only `true` opens a route: the text "false" from a setting does not.
      const uses = {
        guards: [
          ...new Set(
            [own.public === true ? {} : options, entry, own].flatMap(
              (from: Pick<CreateAppOptions, "guards">) => from.guards ?? [],
            ),
          ),
        ],
        interceptors: [options, entry, own].flatMap(
          (from) => from.interceptors ?? [],
        ),
      };
      provideClasses(uses, entry.name);
      return {
        entry,
        route,
        path,
        owner,
        info: Object.freeze({
          method: route.method,
          path,
          controller: entry.name,
          handler: route.name,
        }),
        validates: PART_NAMES.filter((part) => own[part]),
        regex: compilePath(path).regex,
        // The request that is hardest for another route to take, for EXP1009. A
        // parameter holds one character, which is in no path: a space is
        // encoded. A wildcard holds "/", which only a wildcard takes. What
        // matches this matches every longer value too.
        sample: encodePath(path)
          .replace(/:[\w$]+/g, " ")
          .replace(/\/\*.*/, "//"),
        ...uses,
      };
    });
  });
  // The emitter every application has, and the data-style listeners' dependencies.
  const emitter = new EventEmitter(environment);
  if (!providers.has(EventEmitter))
    list(
      { token: EventEmitter, useValue: emitter, scope: "application" },
      "createApp",
    );
  const dataListeners = modules.flatMap(({ listeners = [] }) => listeners);
  for (const { deps } of dataListeners) if (deps) list(deps, "listeners");

  // Wire everything now, so a mistake stops the start. Constructors only
  // wire (rule 3), which is what makes this safe to do without I/O.
  for (const { record } of providers.values()) {
    if (record.scope === "application") container.get(record.token);
  }
  // Each request-scoped controller is made once on a trial request, so a
  // missing provider or a cycle under it shows now, not on a request. One
  // whose scope was not given, and that injects nothing made per request,
  // then lives once per application, as most do.
  const perRequest = new Set<ControllerRecord>();
  for (const entry of controllers) {
    const inferred = inferredScope.has(entry);
    if (!inferred && entry.provider.scope === "application") continue;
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
      run: (event) => listener.call(target, event),
    });
    listenerList.push({ event: listener.event.name, listener: name, priority });
  };
  for (const { record } of providers.values()) {
    if (!("useClass" in record)) continue;
    for (const listener of listenerRecords.get(record.useClass) ?? []) {
      const { name } = record.useClass;
      if (record.scope !== "application")
        throw fail(
          "EXP1008",
          name,
          "handles events, but is created per request",
          [
            "an event has no request.",
            `Mark ${name} with @provideSingleton(), or remove its decorator.`,
          ],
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
  const made =
    <T extends object>(method: keyof T & string, owner: string) =>
    (input: T | Class<T>): T => {
      const part =
        typeof input === "function"
          ? container.get(input as Token<T>)
          : (input as T | undefined);
      if (typeof part?.[method] !== "function")
        throw fail(
          "EXP4006",
          owner,
          cannotTake(input),
          adviceFor(
            input,
            `it has no ${method}().`,
            `Pass an object or a class with ${method}().`,
          ),
        );
      return part;
    };
  const authenticator =
    authenticate &&
    made<Authenticator>("authenticate", "createApp()")(authenticate);
  const authenticatorName = authenticate && nameOf(authenticate);
  const scheme = authenticator?.scheme ?? "Bearer";

  // Two routes that answer the same request (EXP1009). The router would keep
  // both and serve the first, silently: a guarded route could hide behind a
  // public one. A route is refused only where an earlier one takes all of its
  // requests, so `/users/me` after `/users/:id`, and `/Users/:key` too.
  const covers = (first: (typeof routes)[0], other: typeof first): boolean =>
    first.route.method === other.route.method && first.regex.test(other.sample);
  for (const entry of routes) {
    // Itself, where no earlier route takes them.
    const first = routes.find((other) => covers(other, entry))!;
    if (first !== entry)
      throw fail("EXP1009", entry.owner, "can never answer a request", [
        `${first.owner} is first and takes all of them.`,
        `${covers(entry, first) ? "Delete one" : `List ${entry.path} first`}, or change its path.`,
      ]);

    // A guarded route needs to know who is calling (EXP1007).
    if (!authenticator && entry.guards[0])
      throw fail(
        "EXP1007",
        entry.owner,
        "has guards, but createApp() has no authenticate",
        noCaller,
      );
  }

  // Warnings are for development. The one about roles comes once.
  let quiet =
    environmentOf(environment) === "production" ||
    process?.env?.EXPRESSOTS_DEV_WARNINGS === "off";

  // A write route nobody guards is worth a word, when the application
  // authenticates at all: it is the mistake of adding an endpoint and
  // forgetting who may call it.
  if (authenticator && !quiet) {
    const open = routes.flatMap(({ route, path, guards }) =>
      route.method !== "GET" &&
      route.options.public !== true &&
      guards.length === 0
        ? `${route.method} ${path}`
        : [],
    );
    if (open[0]) {
      console.warn(
        `[expressots] These routes change data and no guard protects them: ${open.join(", ")}.\n` +
          "  Fix: add guards, or mark the route { public: true }.",
      );
    }
  }

  const router = micro<Env>(options, authenticator && scheme);
  if (outer[0]) router.use(...outer);

  const known = new Set(container.singletons.values());
  for (const entry of controllers) {
    // Frozen: a handler that keeps a caller's data on the controller would
    // hand it to the next caller, so that throws instead. A freeze is one
    // level deep, so a field that holds a collection stops the start.
    if (perRequest.has(entry)) continue;
    const shared = Object.freeze(container.get(entry.provider.token) as object);
    for (const [field, value] of Object.entries(shared)) {
      if (isMutable(value, known))
        throw fail("EXP1010", `${entry.name}.${field}`, "can change", [
          "every request shares it.",
          "Use a local variable, a provider, or Object.freeze().",
        ]);
    }
  }
  for (const { entry, route, path, owner, info, ...uses } of routes) {
    const shared = perRequest.has(entry)
      ? undefined
      : container.get(entry.provider.token);
    const { body, maxBodySize, status, middleware = [] } = route.options;
    if (maxBodySize !== undefined) checkLimit(maxBodySize, 1, owner);
    const parts = uses.validates.filter((part) => part !== "body");
    const guards = uses.guards.map(made<Guard>("check", owner));
    const interceptors = uses.interceptors.map(
      made<Interceptor>("intercept", owner),
    );

    // The interceptors from `index` on, then the handler. A Response goes to
    // the interceptor around it with headers that can be changed.
    const next = (
      instance: object,
      input: Input,
      context: InterceptorContext,
      index = 0,
    ): unknown =>
      interceptors[index]
        ? interceptors[index].intercept(context, () =>
            heldPromise(
              (async (): Promise<unknown> => {
                const value = await adopt(
                  next(instance, input, context, index + 1),
                );
                return value instanceof Response ? toResponse(value, 1) : value;
              })(),
            ),
          )
        : route.call(instance, input);
    const run = (input: RouteInput): unknown => {
      const instance = shared ?? container.get(entry.provider.token, new Map());
      const result = interceptors[0]
        ? next(
            instance as object,
            input as unknown as Input,
            Object.freeze({
              request: input.request,
              route: info,
              input: input as unknown as Readonly<Record<string, unknown>>,
              principal: input.principal,
            }),
          )
        : route.call(instance, input as unknown as Input);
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
        pending.length
          ? Promise.all(pending.splice(0)).then(finish)
          : errors[0]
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
        // A schema checks a parsed body. Raw bytes are `null` to it, and not
        // `undefined`, which `.optional()` would take for no body.
        if (body)
          take(
            body["~standard"].validate(
              value instanceof Uint8Array ? null : value,
            ),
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
      index: number,
    ): unknown => {
      for (; index < guards.length; index++) {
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
        // So are details nobody awaited: they do not say who it is.
        if (
          !("details" in identity) ||
          isPending(identity.details) ||
          identity instanceof Error
        )
          throw fail("EXP4016", authenticatorName!, "gave no caller", [
            "it is an Error or has no details.",
            "Return { details, roles } or undefined.",
          ]);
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
      return guards[0]
        ? identify(ctx, input, authenticator!.authenticate(request, ctx.env))
        : checked(ctx, input);
    };
    (
      router[route.method.toLowerCase() as "get"] as (
        path: string,
        ...handlers: Array<unknown>
      ) => unknown
    )(
      path,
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

  // The life cycle, as v4's IBootstrap and IShutdown: bootstrap() in the
  // order instances were made, which puts every dependency before what
  // needs it; shutdown() in reverse. Only what lives once per application, and
  // once for an instance two tokens name: an alias, or one value listed twice.
  const finished = new Map<Partial<Shutdown> | null, Token>();
  let starting: Promise<void> | undefined;
  let stopping: Promise<void> | undefined;
  let started = false;
  // The provider start() is at, for the log of a failure.
  let current: Token | undefined;
  const start = (): Promise<void> =>
    (starting ??= (async (): Promise<void> => {
      for (const [token, instance] of container.singletons as Map<
        Token,
        Partial<Bootstrap & Shutdown> | null
      >) {
        // serve() of @expressots/micro/node knows this text: it is no failure.
        if (stopping) throw new Error("stop() was called.");
        if (finished.has(instance)) continue;
        current = token;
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
                `The application did not start: ${nameOf(current)}.bootstrap() failed`,
                { error },
              );
              // The error often quotes a connection string, so it is sent only
              // in development, not in `test` as other errors are.
              const detail =
                environmentOf(environment) === "development"
                  ? `: ${(error as Error | undefined)?.message ?? error}`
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
    describe({ schemas }: { schemas?: SchemaConverter } = {}): AppDescription {
      // Found by `@provide()` when first injected: no module lists it.
      container.provided.forEach((record) => list(record, "provide"));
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
        routes: routes.map((of) => {
          const { entry, validates } = of;
          const own = of.route.options;
          return {
            ...of.info,
            status: own.status ?? 200,
            validates,
            scope: perRequest.has(entry) ? "request" : "application",
            guards: of.guards.map(nameOf),
            interceptors: of.interceptors.map(nameOf),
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
        providers: [...providers.values()]
          .filter(({ record }) =>
            [...controllers].every(
              (entry) => entry.provider.token !== record.token,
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
            scope: record.scope,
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
        if (failed[0])
          throw new Error(`shutdown() failed: ${failed.join(", ")}.`, {
            cause,
          });
      })());
    },
    [PARTS]: () => ({ container, createApp, root, options }),
  });
}
