import type {
  IInterceptor,
  InterceptorClass,
  ComposedInterceptor,
} from "./interceptor.interface.js";

/**
 * Compose multiple interceptors into a pipeline.
 *
 * @layer public
 * @audience application-developers
 * @concept interceptor-composition
 * @difficulty beginner
 *
 * @summary Quick Start
 * Use `pipeInterceptors()` to give a group of interceptors a name. They run as
 * if the route listed them itself: by priority, together with those beside the
 * group. The order you write them in decides only between equal priorities.
 *
 * @example
 * ```typescript
 * // The same as @UseInterceptors(LoggingInterceptor, HeadersInterceptor, AuditInterceptor)
 * @Get("/api/data")
 * @UseInterceptors(
 *   pipeInterceptors(
 *     LoggingInterceptor,
 *     HeadersInterceptor,
 *     AuditInterceptor
 *   )
 * )
 * getData() {}
 * ```
 *
 * @example
 * ```typescript
 * // Reusable interceptor pipeline
 * const apiPipeline = pipeInterceptors(
 *   LoggingInterceptor,
 *   HeadersInterceptor
 * );
 *
 * @Get("/users")
 * @UseInterceptors(apiPipeline)
 * getUsers() {}
 * ```
 *
 * @param interceptors - Interceptor classes or instances to compose
 * @returns ComposedInterceptor that can be used with @UseInterceptors()
 *
 * @layer internal
 * @audience framework-developers
 *
 * **Internal Behavior**
 * - Returns a marker object identified by `__isComposed: true`
 * - InterceptorExecutor flattens composed interceptors
 * - InterceptorExecutor sorts them by priority with the route's others
 * - `mode: "pipe"` is not read
 *
 * @public API
 */
export function pipeInterceptors(
  ...interceptors: Array<IInterceptor | InterceptorClass>
): ComposedInterceptor {
  return {
    __isComposed: true,
    interceptors,
    mode: "pipe",
  };
}

/**
 * Group interceptors that are all required.
 *
 * @layer public
 * @audience application-developers
 * @concept interceptor-composition
 * @difficulty beginner
 *
 * @summary Quick Start
 * Does the same as `pipeInterceptors()`, order included: they run by priority,
 * and one that throws ends the request with its error. The name says that all
 * of them are required.
 *
 * @example
 * ```typescript
 * // Each of them can refuse the request by throwing
 * @Post("/secure")
 * @UseInterceptors(
 *   combineInterceptors(
 *     CsrfInterceptor,
 *     RateLimitInterceptor
 *   )
 * )
 * secureEndpoint() {}
 * ```
 *
 * @example
 * ```typescript
 * // Reusable interceptor group
 * const writeInterceptors = combineInterceptors(
 *   CsrfInterceptor,
 *   RateLimitInterceptor
 * );
 *
 * @Post("/api")
 * @UseInterceptors(writeInterceptors)
 * handleApi() {}
 * ```
 *
 * @param interceptors - Interceptor classes or instances to combine
 * @returns ComposedInterceptor that can be used with @UseInterceptors()
 *
 * @layer internal
 * @audience framework-developers
 *
 * **Internal Behavior**
 * - Returns a marker object identified by `__isComposed: true`
 * - InterceptorExecutor flattens composed interceptors
 * - InterceptorExecutor sorts them by priority with the route's others
 * - `mode: "combine"` is not read: they run as with `pipeInterceptors()`
 *
 * @public API
 */
export function combineInterceptors(
  ...interceptors: Array<IInterceptor | InterceptorClass>
): ComposedInterceptor {
  return {
    __isComposed: true,
    interceptors,
    mode: "combine",
  };
}
