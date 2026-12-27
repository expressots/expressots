/**
 * Interceptor module - AOP (Aspect-Oriented Programming) for ExpressoTS
 *
 * @module interceptor
 *
 * Interceptors run code around routes: logging, timing, response headers,
 * refusing a request by throwing. The route sends its own answer, and its
 * errors go to the exception filters: see `CallHandler`.
 *
 * @example
 * ```typescript
 * // Create a custom interceptor
 * @Interceptor({ priority: 10 })
 * @provide(MyInterceptor)
 * export class MyInterceptor implements IInterceptor {
 *   async intercept(context: ExecutionContext, next: CallHandler) {
 *     console.log(`Before ${context.getHandler()}`);
 *     return next.handle();
 *   }
 * }
 *
 * // Apply to a route
 * @Get("/data")
 * @UseInterceptors(MyInterceptor)
 * getData() {}
 * ```
 */

// Core interfaces and types
export * from "./interceptor.interface.js";
export * from "./interceptor-constants.js";

// Decorators
export * from "./interceptor-decorators.js";

// Registry and Executor
export * from "./interceptor-registry.js";
export * from "./interceptor-executor.js";
export {
  warnOfInterceptors,
  refuseInterceptors,
  refuseSkippedInterceptors,
} from "./interceptor-warnings.js";

// Conditional interceptors
export * from "./conditional-interceptor.js";

// Composition utilities
export * from "./interceptor-composition.js";

// Execution context
export * from "./execution-context.js";

// Built-in interceptors
export * from "./interceptors/index.js";
