/**
 * A controller written as data: its dependencies by name and its routes,
 * whose handlers are typed from each route's schemas. `@controller()`
 * builds the same record from a class.
 */

import type { GuardInput } from "./auth.js";
import { inject } from "./container.js";
import type { InterceptorInput } from "./interceptors.js";
import { checkNames } from "./option-names.js";
import type {
  ControllerRecord,
  Input,
  KnownRouteOptions,
  Method,
  RouteOptions,
  RouteRecord,
  Scope,
} from "./records.js";
import { callerLocation, inferredScope } from "./registry.js";
import { token, type Token } from "./tokens.js";

type Instances<D> = { [K in keyof D]: D[K] extends Token<infer T> ? T : never };

/** A route declared in a data-style controller. */
export interface RouteDeclaration<D> {
  readonly method: Method;
  readonly path: string;
  readonly options: RouteOptions;
  readonly handler: (input: never, deps: Instances<D>) => unknown;
}

/** The builders a data-style controller's `routes` receives. */
export type RouteBuilders<D> = {
  [M in Method]: <const O extends KnownRouteOptions<O>>(
    path: string,
    options: O,
    handler: (input: Input<O>, deps: Instances<D>) => unknown,
  ) => RouteDeclaration<D>;
};

/**
 * What a data-style controller declares.
 * @public API
 */
export interface ControllerSpec<D extends Record<string, Token>> {
  name?: string;
  scope?: Scope;
  deps?: D;
  /** Guards for every route, after the application's. */
  guards?: ReadonlyArray<GuardInput>;
  /** Interceptors around every handler. */
  interceptors?: ReadonlyArray<InterceptorInput>;
  routes: (route: RouteBuilders<D>) => Record<string, RouteDeclaration<D>>;
}

/** Every name of a {@link ControllerSpec}, for {@link checkNames}. */
const SPEC_NAMES = [
  "name",
  "scope",
  "deps",
  "guards",
  "interceptors",
  "routes",
] as const;

const builders = Object.fromEntries(
  (["GET", "POST", "PUT", "PATCH", "DELETE"] as const).map((verb) => [
    verb,
    (
      path: string,
      options: RouteOptions,
      handler: RouteDeclaration<never>["handler"],
    ): RouteDeclaration<never> => ({
      method: verb,
      path,
      options,
      handler,
    }),
  ]),
);

/**
 * A controller written as data.
 *
 * @example
 * ```typescript
 * export const UserController = defineController("/users", {
 *   name: "UserController",
 *   deps: { users: UserService },
 *   routes: (route) => ({
 *     get: route.GET("/:id", { params: UserParams }, ({ params }, { users }) => users.find(params.id)),
 *   }),
 * });
 * ```
 * @public API
 */
export function defineController<
  D extends Record<string, Token> = Record<string, never>,
>(prefix: string, spec: ControllerSpec<D>): ControllerRecord {
  const name = spec.name ?? `defineController(${prefix})`;
  const deps = Object.entries(spec.deps ?? {}) as Array<[string, Token]>;
  const declared = spec.routes(builders as unknown as RouteBuilders<D>);
  const routes: Array<RouteRecord> = Object.entries(declared).map(
    ([routeName, route]) =>
      Object.freeze({
        name: routeName,
        method: route.method,
        path: route.path,
        options: Object.freeze({ ...route.options }),
        call(instance: unknown, input: Input) {
          return (route.handler as (input: Input, deps: unknown) => unknown)(
            input,
            instance,
          );
        },
      }),
  );
  const source = callerLocation();
  // Its dependencies are a factory provider, so the container creates a
  // data-style controller as it creates a decorated one.
  const record: ControllerRecord = Object.freeze({
    name,
    prefix,
    guards: Object.freeze([...(spec.guards ?? [])]),
    interceptors: Object.freeze([...(spec.interceptors ?? [])]),
    provider: Object.freeze({
      token: token(name),
      useFactory() {
        return Object.fromEntries(deps.map(([key, dep]) => [key, inject(dep)]));
      },
      scope: spec.scope ?? "application",
    }),
    routes: Object.freeze(routes),
    source,
    check() {
      checkNames(spec, SPEC_NAMES, name);
    },
  });
  if (spec.scope === undefined) inferredScope.add(record);
  return record;
}
