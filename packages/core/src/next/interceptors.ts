/**
 * Interceptors: code around a route's handler, which sees the route, the
 * checked input and the principal, and what the handler returns.
 */

import type { Method } from "./records.js";
import type { Principal } from "./auth.js";
import type { Class } from "./tokens.js";

/**
 * What an interceptor is given.
 * @public API
 */
export interface InterceptorContext {
  readonly request: Request;
  readonly route: {
    readonly method: Method;
    readonly path: string;
    readonly controller: string;
    readonly handler: string;
  };
  /** The handler's object, its parts already checked. */
  readonly input: Readonly<Record<string, unknown>>;
  readonly principal: Principal | undefined;
}

/**
 * Runs around a route's handler: before it, after it, and around what it
 * throws. Call `next()` to go on; what it returns is the handler's result.
 * Return or await `next()`, at once or later: an error of the handler is not
 * seen otherwise.
 * @public API
 */
export interface Interceptor {
  readonly name?: string;
  intercept(context: InterceptorContext, next: () => Promise<unknown>): unknown;
}

/**
 * An interceptor as options list it: a value, or a provider class the
 * container creates.
 * @public API
 */
export type InterceptorInput = Interceptor | Class<Interceptor>;
