/**
 * The decorators: a layer that only records data. `@Controller` turns what
 * its methods recorded into the same record `controller()` builds,
 * `@Module` into the record `module()` builds. Each works in both
 * decorator modes: standard (the taught one, TypeScript's default) and
 * legacy (`experimentalDecorators`, as v4 projects have).
 */

import type {
  Input,
  Method,
  RouteOptions,
  RouteRecord,
  Scope,
} from "./records.js";
import {
  callerLocation,
  controllerRecords,
  injectableScopes,
  module,
  moduleRecords,
  type ModuleSpec,
} from "./registry.js";
import type { GuardInput } from "./auth.js";
import type { InterceptorInput } from "./interceptors.js";
import type { Class } from "./tokens.js";

// Standard decorators keep metadata under Symbol.metadata, which Node and
// Bun do not define yet. It has to exist before a decorated class is.
(Symbol as { metadata?: symbol }).metadata ??= Symbol.for("Symbol.metadata");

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
 * Options of {@link Controller}.
 * @public API
 */
export interface ControllerOptions {
  /** One instance per application (the default), or one per request. */
  scope?: Scope;
  /**
   * Guards for every route of the controller, after the application's. A
   * handler's principal is typed only by its own route's guards.
   */
  guards?: ReadonlyArray<GuardInput>;
  /** Interceptors around every handler of the controller. */
  interceptors?: ReadonlyArray<InterceptorInput>;
}

/**
 * Mark a class as a controller: its routes are the methods with a route
 * decorator, served under `prefix`.
 * @public API
 */
export function Controller(prefix: string, options: ControllerOptions = {}) {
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
    controllerRecords.set(
      target,
      Object.freeze({
        name: target.name,
        prefix,
        provider: Object.freeze({
          token: target,
          useClass: target,
          scope: options.scope ?? "application",
        }),
        routes: Object.freeze(routes),
        ...(options.guards?.length
          ? { guards: Object.freeze([...options.guards]) }
          : {}),
        ...(options.interceptors?.length
          ? { interceptors: Object.freeze([...options.interceptors]) }
          : {}),
        ...(source ? { source } : {}),
      }),
    );
  };
}

/**
 * A route decorator. In standard mode the compiler checks the method
 * against the route's options: a handler whose object does not fit fails
 * with TS1241 and the two types.
 * @public API
 */
export interface RouteDecorator<O extends RouteOptions> {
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
  return <const O extends RouteOptions = Record<never, never>>(
    path: string,
    options?: O,
  ): RouteDecorator<O> =>
    ((value: unknown, context: unknown, descriptor?: unknown): void => {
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
}

/** @public API */
export const Get = route("GET");
/** @public API */
export const Post = route("POST");
/** @public API */
export const Put = route("PUT");
/** @public API */
export const Patch = route("PATCH");
/** @public API */
export const Delete = route("DELETE");

/**
 * Options of {@link Injectable}.
 * @public API
 */
export interface InjectableOptions {
  /** One instance per application (the default), per request, or per injection. */
  scope?: Scope;
}

/**
 * Mark a class as a provider, with its scope. A module still lists it.
 * @public API
 */
export function Injectable(options: InjectableOptions = {}) {
  return <T extends Class>(
    target: T,
    context?: ClassDecoratorContext<T>,
  ): void => {
    void context;
    injectableScopes.set(target, options.scope ?? "application");
  };
}

/**
 * Mark a class as a module: the controllers it serves, the providers it
 * lists and the modules it brings in.
 * @public API
 */
export function Module(spec: Omit<ModuleSpec, "name">) {
  const source = callerLocation();
  return <T extends Class>(
    target: T,
    context?: ClassDecoratorContext<T>,
  ): void => {
    void context;
    moduleRecords.set(target, module({ ...spec, name: target.name }, source));
  };
}
