import { Request, Response } from "express";
import type { Container, interfaces } from "../di/inversify.js";

/**
 * Execution context providing comprehensive information for interceptor decisions.
 *
 * @layer public
 * @audience application-developers
 * @concept execution-context
 * @difficulty beginner
 *
 * @summary Quick Start
 * ExecutionContext gives an interceptor the request, the response, the route
 * and the DI container.
 *
 * @example
 * ```typescript
 * async intercept(context: ExecutionContext, next: CallHandler) {
 *   const { method, path } = context.getRequest();
 *   console.log(`${method} ${path} runs ${context.getHandler()}`);
 *   return next.handle();
 * }
 * ```
 *
 * @public API
 */
export interface ExecutionContext {
  /**
   * Get the Express request object
   */
  getRequest(): Request;

  /**
   * Get the Express response object
   */
  getResponse(): Response;

  /**
   * Get the DI container (request-scoped child container)
   */
  getContainer(): Container;

  /**
   * Get a service from the container. Its registration decides how long the
   * instance lives and who shares it.
   * @param identifier - Service identifier
   * @param scopeName - Not used: it selects no instance, such as one for the
   *   current tenant. Pass the tenant's id to the service's method.
   */
  getScoped<T>(
    identifier: interfaces.ServiceIdentifier<T>,
    scopeName?: string,
  ): T;

  /**
   * Get controller class
   */
  getClass(): NewableFunction;

  /**
   * Get method/handler name
   */
  getHandler(): string;

  /**
   * Get route information
   */
  getRoute(): {
    path: string;
    method: string;
    params: Record<string, unknown>;
    query: Record<string, unknown>;
  };

  /**
   * Get/set custom data on context for passing between interceptors
   */
  getData<T = unknown>(key: string): T | undefined;
  setData<T = unknown>(key: string, value: T): void;
}

/**
 * Call handler for executing the next interceptor or the route handler.
 *
 * @layer public
 * @audience application-developers
 * @concept call-handler
 * @difficulty beginner
 *
 * @summary Quick Start
 * Call `next.handle()` to go on to the next interceptor, or from the last one
 * to the route. Without that call the handler does not run, and the request
 * gets no answer unless the interceptor sends one or throws.
 *
 * The route sends its own answer and handles its own errors:
 * - `handle()` gives `undefined`, or what the next interceptor returned.
 * - It does not reject when the handler or a guard throws. Use an exception
 *   filter for those errors.
 * - On a route without a guard, the answer is out when it is done: set headers
 *   before the call.
 * - On a route with a guard, it is done before the guard has decided and before
 *   the handler has run. For the time or the status of any route, listen to the
 *   response's `finish` event.
 *
 * @example
 * ```typescript
 * async intercept(context: ExecutionContext, next: CallHandler) {
 *   context.getResponse().setHeader("X-Api-Version", "2");
 *   return next.handle();
 * }
 * ```
 *
 * @public API
 */
export interface CallHandler<T = unknown> {
  /**
   * Run the next interceptor, or the route after the last one.
   * @returns What the next interceptor returned; `undefined` from the route,
   *   which sends the handler's value itself
   */
  handle(): Promise<T>;
}

/**
 * Interceptor interface for AOP (Aspect-Oriented Programming) cross-cutting concerns.
 *
 * @layer public
 * @audience application-developers
 * @concept interceptor-interface
 * @difficulty intermediate
 *
 * @summary Quick Start
 * Implement this interface for work around a route that does not change its
 * answer's body, such as logging, timing, response headers, or refusing a
 * request by throwing. See {@link CallHandler} for what `next.handle()` does.
 *
 * @example
 * ```typescript
 * @Interceptor({ priority: 1 })
 * @provide(RequestLogInterceptor)
 * export class RequestLogInterceptor implements IInterceptor {
 *   async intercept(context: ExecutionContext, next: CallHandler) {
 *     const { method, path } = context.getRequest();
 *     const response = context.getResponse();
 *     const start = Date.now();
 *     response.once("finish", () =>
 *       console.log(`${method} ${path} ${response.statusCode} ${Date.now() - start}ms`),
 *     );
 *     return next.handle();
 *   }
 * }
 * ```
 *
 * @layer internal
 * @audience framework-developers
 *
 * **Internal Architecture**
 *
 * Interceptors are executed by InterceptorExecutor in priority order:
 * 1. Resolved from registry or container
 * 2. Sorted by priority (lower = earlier)
 * 3. Executed in pipeline (each wraps the next), before the route's guards
 *
 * **Execution Flow**
 * ```
 * Request → Interceptor1 → Interceptor2 → Guards → Handler → Response
 * ```
 *
 * @public API
 */
export interface IInterceptor<T = unknown> {
  /**
   * Runs before the route's guards and handler.
   *
   * @layer public
   * @audience application-developers
   *
   * @param context - Execution context with request, response, container info
   * @param next - Call handler to proceed to next interceptor or route handler
   * @returns Given to the interceptor outside this one, and not sent to the
   *   client: the answer is what the handler returns
   *
   * @public API
   */
  intercept(context: ExecutionContext, next: CallHandler<T>): Promise<T>;

  /**
   * Optional: Execution priority (lower = earlier, wraps later interceptors).
   * Default: 100
   *
   * @default 100
   *
   * @example
   * ```typescript
   * @Interceptor({ priority: 1 })  // Runs first (outermost wrapper)
   * export class LoggingInterceptor implements IInterceptor { }
   * ```
   */
  priority?: number;
}

/**
 * Type for interceptor class constructor
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type InterceptorClass = new (...args: Array<any>) => IInterceptor;

/**
 * Metadata for interceptor registration
 */
export interface InterceptorMetadata {
  /**
   * Execution priority
   */
  priority: number;

  /**
   * The interceptor class
   */
  interceptor: NewableFunction;
}

/**
 * Options for conditional interceptor execution
 */
export interface ConditionalInterceptorOptions {
  /**
   * Condition function to determine if interceptor should run
   */
  condition: (context: ExecutionContext) => boolean | Promise<boolean>;

  /**
   * The interceptor to conditionally execute
   */
  interceptor: IInterceptor | InterceptorClass;
}

/**
 * Marker interface for composed interceptors
 */
export interface ComposedInterceptor {
  __isComposed: true;
  interceptors: Array<IInterceptor | InterceptorClass>;
  /** Which function made it. Nothing reads it: both run the same way. */
  mode: "pipe" | "combine";
}

/**
 * Marker interface for conditional interceptors
 */
export interface ConditionalInterceptor {
  __isConditional: true;
  condition: (context: ExecutionContext) => boolean | Promise<boolean>;
  interceptor: IInterceptor | InterceptorClass;
  type: "when" | "unless";
}

/**
 * Type guard for conditional interceptor
 */
export function isConditionalInterceptor(
  value: unknown,
): value is ConditionalInterceptor {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as ConditionalInterceptor).__isConditional === true
  );
}

/**
 * Type guard for composed interceptor
 */
export function isComposedInterceptor(
  value: unknown,
): value is ComposedInterceptor {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as ComposedInterceptor).__isComposed === true
  );
}
