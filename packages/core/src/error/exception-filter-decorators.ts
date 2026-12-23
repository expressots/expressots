import "reflect-metadata";
import {
  EXCEPTION_FILTER_METADATA_KEY,
  FILTER_MARK,
} from "./exception-filter-constants.js";
import type {
  IExceptionFilter,
  ExceptionFilterMetadata,
  ErrorConstructor,
} from "./exception-filter.interface.js";

/**
 * Decorator to mark a class as an exception filter for specific exception types.
 *
 * @layer public
 * @audience application-developers
 * @concept exception-filter
 * @difficulty intermediate
 *
 * @summary Quick Start
 * Create exception filters to handle specific error types.
 *
 * @example
 * ```typescript
 * @Catch(AppError)
 * export class AppErrorFilter extends BaseExceptionFilter {
 *   catch(exception: AppError, context: ExceptionContext): void {
 *     // Handle AppError
 *   }
 * }
 * ```
 *
 * @param exceptionTypes - Exception types this filter handles. If empty, handles all exceptions.
 * @returns ClassDecorator
 *
 * @layer internal
 * @audience framework-developers
 *
 * **Internal Behavior**
 * - Stores filter metadata in Reflect
 * - Registers in global registry for auto-discovery
 * - ExceptionFilterRegistry discovers filters during initialization
 * - Supports inheritance matching (parent filters handle child exceptions)
 *
 * **Exception Matching**
 * - Filters of the application are asked before the framework's
 * - Within each: exact type, then parent types, then catch-all (`Error`)
 *
 * @see {@link ExceptionFilterRegistry} for auto-discovery mechanism
 * @see {@link UseFilters} for applying filters to routes
 *
 * @layer advanced
 * @audience power-users
 *
 * **Advanced Usage**
 *
 * Catch multiple exception types:
 * ```typescript
 * @Catch(ValidationError, TypeError)
 * export class ValidationErrorFilter extends BaseExceptionFilter {
 *   catch(exception: Error, context: ExceptionContext): void {
 *     // Handle both ValidationError and TypeError
 *   }
 * }
 * ```
 *
 * Global catch-all filter:
 * ```typescript
 * @Catch()  // No types = catch all
 * export class GlobalExceptionFilter extends BaseExceptionFilter {
 *   catch(exception: Error, context: ExceptionContext): void {
 *     // Handle all unhandled exceptions
 *   }
 * }
 * ```
 *
 * @public API
 */
export function Catch(
  ...exceptionTypes: Array<ErrorConstructor>
): ClassDecorator {
  return (target: NewableFunction) => {
    // If no exception types provided, catch all (Error base class)
    const typesToCatch = exceptionTypes.length > 0 ? exceptionTypes : [Error];

    const metadata: ExceptionFilterMetadata = {
      exceptionTypes: typesToCatch,
      filter: target,
    };

    Reflect.defineMetadata(
      EXCEPTION_FILTER_METADATA_KEY.exceptionFilter,
      metadata,
      target,
    );

    // Register filter in global registry for auto-discovery
    const existingFilters =
      (Reflect.getMetadata(
        EXCEPTION_FILTER_METADATA_KEY.exceptionFilter,
        Reflect,
      ) as Array<ExceptionFilterMetadata>) || [];

    const newFilters = [...existingFilters, metadata];
    Reflect.defineMetadata(
      EXCEPTION_FILTER_METADATA_KEY.exceptionFilter,
      newFilters,
      Reflect,
    );
  };
}

/**
 * Marks a filter as the framework's own: it is asked after the filters of
 * the application.
 * @internal
 */
export function BuiltInFilter(target: NewableFunction): void {
  Reflect.defineMetadata(FILTER_MARK.builtIn, true, target);
}

/**
 * Decorator to apply exception filters at controller or method level.
 *
 * On a route a filter answers the errors its `@Catch()` names, subclasses
 * included, and no others: a guard's refusal (an `AppError`, 401 or 403)
 * is answered by the framework unless a filter names it. `@Catch()` with
 * nothing named answers every error, and so does a class with no `@Catch()`.
 *
 * A filter named here is not one for the whole application: on other
 * routes, `@Catch()` and the framework's error classes stay with the
 * framework's filters.
 *
 * @layer public
 * @audience application-developers
 * @concept exception-filter-application
 * @difficulty beginner
 *
 * @summary Quick Start
 * Apply exception filters to protect routes with custom error handling.
 *
 * @example
 * ```typescript
 * // Controller-level filter
 * @UseFilters(AppErrorFilter, ValidationErrorFilter)
 * @controller("/users")
 * export class UserController {
 *   @Get("/")
 *   getUsers() {
 *     // Each answers the errors it names, in every method
 *   }
 * }
 * ```
 *
 * @example
 * ```typescript
 * // Method-level filter (asked before the controller's)
 * @controller("/users")
 * export class UserController {
 *   @Get("/")
 *   @UseFilters(NotFoundFilter)
 *   getUser(@param("id") id: string) {
 *     // NotFoundFilter answers a NotFoundError thrown here
 *   }
 * }
 * ```
 *
 * @param filters - Exception filter classes to apply
 * @returns ClassDecorator & MethodDecorator
 *
 * @layer internal
 * @audience framework-developers
 *
 * **Internal Behavior**
 * - Stores filter metadata on controller/method
 * - Within one place the filter with the closest type is asked first
 * - Filters are resolved and executed by ExceptionHandlerMiddleware
 * - Execution order: method filters → controller filters → global filters
 *
 * @see {@link Catch} for creating exception filters
 * @see {@link ExceptionHandlerMiddleware} for execution logic
 *
 * @public API
 */
export function UseFilters(
  ...filters: Array<new (...args: Array<unknown>) => IExceptionFilter>
): ClassDecorator & MethodDecorator {
  return (
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    target: any,
    propertyKey?: string | symbol,
  ) => {
    for (const filter of filters) {
      if (typeof filter === "function") {
        Reflect.defineMetadata(FILTER_MARK.onRoute, true, filter);
      }
    }

    if (propertyKey) {
      // Method-level filter
      const existingFilters =
        (Reflect.getMetadata(
          EXCEPTION_FILTER_METADATA_KEY.methodExceptionFilters,
          target.constructor,
          propertyKey,
        ) as Array<new (...args: Array<unknown>) => IExceptionFilter>) || [];

      const newFilters = [...existingFilters, ...filters];
      Reflect.defineMetadata(
        EXCEPTION_FILTER_METADATA_KEY.methodExceptionFilters,
        newFilters,
        target.constructor,
        propertyKey,
      );
    } else {
      // Controller-level filter
      const existingFilters =
        (Reflect.getMetadata(
          EXCEPTION_FILTER_METADATA_KEY.controllerExceptionFilters,
          target,
        ) as Array<new (...args: Array<unknown>) => IExceptionFilter>) || [];

      const newFilters = [...existingFilters, ...filters];
      Reflect.defineMetadata(
        EXCEPTION_FILTER_METADATA_KEY.controllerExceptionFilters,
        newFilters,
        target,
      );
    }
  };
}
