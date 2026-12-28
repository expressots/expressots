/**
 * The decorators: a layer that only records data. `@controller` turns what
 * its methods recorded into the same record `defineController()` builds;
 * `@provide()` and its siblings record a provider's scope. Each works in
 * both decorator modes: standard (the taught one, TypeScript's default)
 * and legacy (`experimentalDecorators`, as v4 projects have).
 *
 * Names follow one rule: what you call is camelCase, as v4's `@controller`
 * and `@provide` are; HTTP methods are spelled as HTTP spells them
 * (`@GET`, `@DELETE`), since `delete` cannot name a function.
 */

import type {
  ControllerRecord,
  IfReturnsError,
  Input,
  KnownRouteOptions,
  Method,
  Refused,
  RouteOptions,
  RouteRecord,
  Scope,
} from "./records.js";
import {
  callerLocation,
  controllerRecords,
  inferredScope,
  provideAliases,
  provideScopes,
} from "./registry.js";
import { checkNames, fail } from "./option-names.js";
import type { GuardInput } from "./auth.js";
import type { InterceptorInput } from "./interceptors.js";
import type { Class, Token } from "./tokens.js";

// Symbol.metadata is polyfilled by registry.ts, imported above, before
// any class here is decorated.

const ROUTES = Symbol.for("expressots.next.routes");
/** Routes recorded in legacy mode, by the class's prototype. */
const legacyRoutes = new WeakMap<object, Array<PendingRoute>>();

interface PendingRoute {
  name: string;
  method: Method;
  path: string;
  options: RouteOptions;
}

/** Whether a decorator was called the standard way, with a context object. */
function isContext(value: unknown): value is {
  kind: string;
  name?: unknown;
  metadata?: Record<PropertyKey, unknown>;
} {
  return typeof value === "object" && value !== null && "kind" in value;
}

/** A class's own list in its metadata, starting from what it inherits. */
function ownRoutes(
  metadata: Record<PropertyKey, unknown>,
): Array<PendingRoute> {
  if (Object.prototype.hasOwnProperty.call(metadata, ROUTES))
    return metadata[ROUTES] as Array<PendingRoute>;
  const own = [
    ...((metadata[ROUTES] as Array<PendingRoute> | undefined) ?? []),
  ];
  metadata[ROUTES] = own;
  return own;
}

/**
 * Options of {@link controller}.
 * @public API
 */
export interface ControllerOptions {
  /**
   * One instance per application, or one per request. Left out, the
   * controller lives once per application unless something it injects is
   * created per request; once per application, it is frozen, so a handler
   * cannot keep one caller's data on it for the next, and a field that
   * holds a mutable array, object, `Map` or `Set` stops the start (EXP1010).
   * Neither reaches a `#private` field: keep no state in one.
   */
  scope?: Scope;
  /**
   * Guards for every route of the controller, after the application's. A
   * handler's principal is typed only by its own route's guards.
   */
  guards?: ReadonlyArray<GuardInput>;
  /** Interceptors around every handler of the controller. */
  interceptors?: ReadonlyArray<InterceptorInput>;
}

/** Every option of {@link controller}, for {@link checkNames}. */
const CONTROLLER_NAMES = ["scope", "guards", "interceptors"] as const;

/**
 * Mark a class as a controller: its routes are the methods with a route
 * decorator, served under `prefix`.
 * @public API
 */
export function controller(prefix: string, options: ControllerOptions = {}) {
  checkPath(prefix, "@controller", prefix);
  const source = callerLocation();
  return <T extends Class>(
    target: T,
    context?: ClassDecoratorContext<T>,
  ): void => {
    const pending = isContext(context)
      ? ownRoutes((context.metadata ?? {}) as Record<PropertyKey, unknown>)
      : (legacyRoutes.get(target.prototype) ?? []);
    const routes: Array<RouteRecord> = pending.map((route) =>
      Object.freeze({
        ...route,
        call: (instance: unknown, input: Input) =>
          (instance as Record<string, (input: Input) => unknown>)[route.name](
            input,
          ),
      }),
    );
    const record: ControllerRecord = Object.freeze({
      name: target.name,
      prefix,
      provider: Object.freeze({
        token: target,
        useClass: target,
        scope: options.scope ?? "application",
      }),
      routes: Object.freeze(routes),
      guards: options.guards,
      interceptors: options.interceptors,
      source,
      check: () =>
        checkNames(
          options,
          CONTROLLER_NAMES,
          `@controller() on ${target.name}`,
        ),
    });
    if (options.scope === undefined) inferredScope.add(record);
    controllerRecords.set(target, record);
  };
}

/**
 * A route decorator. In standard mode the compiler checks the method
 * against the route's options: a handler whose object does not fit fails
 * with TS1241 and the two types, one that returns an error with TS1270.
 * @public API
 */
export interface RouteDecorator<O extends RouteOptions> {
  <This, F extends (this: This, input: Input<O>) => unknown>(
    value: F & IfReturnsError<ReturnType<F>>,
    context: ClassMethodDecoratorContext<This, F>,
  ): Refused<ReturnType<F>, void>;
  <F extends (input: Input<O>) => unknown>(
    target: object,
    key: string | symbol,
    descriptor: TypedPropertyDescriptor<F> & IfReturnsError<ReturnType<F>>,
  ): Refused<ReturnType<F>, void>;
  <This, F extends (this: This, input: Input<O>) => unknown>(
    value: F,
    context: ClassMethodDecoratorContext<This, F>,
  ): void;
  <F extends (input: Input<O>) => unknown>(
    target: object,
    key: string | symbol,
    descriptor: TypedPropertyDescriptor<F>,
  ): void;
}

function route(method: Method) {
  return <const O extends KnownRouteOptions<O> = Record<never, never>>(
    path: string,
    options?: O,
  ): RouteDecorator<O> => {
    checkPath(path, `@${method}`, options);
    return ((value: unknown, context: unknown, descriptor?: unknown): void => {
      if (isContext(context)) {
        const routes = ownRoutes(
          (context.metadata ?? {}) as Record<PropertyKey, unknown>,
        );
        routes.push({
          name: String(context.name),
          method,
          path,
          options: options ?? {},
        });
        return;
      }
      void descriptor;
      const prototype = value as object;
      const routes = legacyRoutes.get(prototype) ?? [];
      routes.push({
        name: String(context),
        method,
        path,
        options: options ?? {},
      });
      legacyRoutes.set(prototype, routes);
    }) as RouteDecorator<O>;
  };
}

/** @public API */
export const GET = /* @__PURE__ */ route("GET");
/** @public API */
export const POST = /* @__PURE__ */ route("POST");
/** @public API */
export const PUT = /* @__PURE__ */ route("PUT");
/** @public API */
export const PATCH = /* @__PURE__ */ route("PATCH");
/** @public API */
export const DELETE = /* @__PURE__ */ route("DELETE");

function provider(scope: Scope) {
  return (token?: Token) =>
    <T extends Class>(target: T, context?: ClassDecoratorContext<T>): void => {
      void context;
      provideScopes.set(target, scope);
      if (token !== undefined && token !== target)
        provideAliases.set(token, target);
    };
}

/**
 * Provide a class, created once per request, as v4's `@provide` is. No
 * module has to list it: `inject()` finds it. Given a token, the class is
 * what `inject(token)` gives.
 * @public API
 */
export const provide = /* @__PURE__ */ provider("request");

/**
 * Provide a class, created once per application: for a use case or a
 * provider with no per-request state, which is most of them.
 * @public API
 */
export const provideSingleton = /* @__PURE__ */ provider("application");

/**
 * Provide a class, created anew each time it is injected.
 * @public API
 */
export const provideTransient = /* @__PURE__ */ provider("transient");

/** Refuse a decorator with no path, also one that stands there uncalled. */
function checkPath(path: unknown, who: string, target?: unknown): void {
  if (typeof path === "string") return;
  const on =
    typeof target === "string" ? target : (target as { name?: string })?.name;
  throw fail("EXP4006", on ? `${who} on ${on}` : `${who}()`, "has no path", [
    "it says which requests to answer.",
    `Write ${who}("/").`,
  ]);
}
