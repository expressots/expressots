import { Request, Response, NextFunction } from "express";
import { interfaces } from "../di/inversify.js";
import { ExceptionFilterRegistry } from "./exception-filter-registry.js";
import { Logger } from "../provider/logger/logger.provider.js";
import type {
  ExceptionContext,
  ExceptionFilterMetadata,
  IExceptionFilter,
  IHttpContext,
} from "./exception-filter.interface.js";
import { AppError, StatusCode } from "./index.js";
import { EXCEPTION_FILTER_METADATA_KEY } from "./exception-filter-constants.js";
import {
  getErrorHints,
  formatSuggestions,
  getDefaultSuggestionsConfig,
  type SuggestionsConfig,
} from "../provider/logger/logger.suggestions.js";

/**
 * Type for a constructor function (class)
 */
type NewableFunction = new (...args: Array<unknown>) => unknown;

/**
 * Answers an error that no exception filter handled.
 */
export type ExceptionFallback = (
  error: Error,
  req: Request,
  res: Response,
  next: NextFunction,
) => void;

/** A filter class, as `@UseFilters()` takes it. */
type FilterConstructor = new (...args: Array<unknown>) => IExceptionFilter;

/** The rank of a filter that catches everything: after every named type. */
const CATCHES_ALL = Number.MAX_SAFE_INTEGER;

/**
 * How closely the types a filter's `@Catch()` names fit an error: 0 for
 * the error's own class, 1 for its parent, and so on. `Error`, which is
 * what `@Catch()` with nothing named records, fits everything and comes
 * last, and so does a class with no `@Catch()`. A class that extends a
 * filter and has no `@Catch()` of its own catches what its parent names.
 *
 * It is the comparison `ExceptionFilterRegistry.getFilters()` makes for
 * filters found globally: both follow the error's class up its parents.
 *
 * @returns The rank, or `undefined` when the filter does not name the error.
 */
function fitOf(filter: FilterConstructor, error: unknown): number | undefined {
  const types = (
    Reflect.getMetadata(
      EXCEPTION_FILTER_METADATA_KEY.exceptionFilter,
      filter,
    ) as ExceptionFilterMetadata | undefined
  )?.exceptionTypes as Array<unknown> | undefined;
  if (!types) return CATCHES_ALL;

  let distance = 0;
  let type: unknown = (error as { constructor?: unknown } | null | undefined)
    ?.constructor;
  while (typeof type === "function" && type !== Error) {
    if (types.includes(type)) return distance;
    type = Object.getPrototypeOf(type);
    distance++;
  }
  return types.includes(Error) ? CATCHES_ALL : undefined;
}

/**
 * The filters of one place (a method, or a controller) that fit an error,
 * the closest fit first. Filters that fit equally keep their order.
 */
function filtersThatFit(
  filters: Array<FilterConstructor> | undefined,
  error: unknown,
): Array<FilterConstructor> {
  if (!filters?.length) return [];
  return filters
    .map((filter) => ({ filter, fit: fitOf(filter, error) }))
    .filter((one): one is { filter: FilterConstructor; fit: number } => {
      return one.fit !== undefined;
    })
    .sort((a, b) => a.fit - b.fit)
    .map(({ filter }) => filter);
}

/**
 * Type for Express handler with ExpressoTS metadata attached
 */
interface ExpressoTSHandler {
  __expressotsController?: NewableFunction;
  __expressotsMethod?: string;
  __expressotsControllerName?: string;
}

/**
 * Enhanced error handler middleware that integrates with exception filters
 * Supports route-specific filters, exception type filters, and fallback handling
 */
export class ExceptionHandlerMiddleware {
  private registry?: ExceptionFilterRegistry;
  private container?: interfaces.Container;
  private logger?: Logger;
  private showStackTrace: boolean;
  private fallback?: ExceptionFallback;

  /**
   * @param container - Container the filters are resolved from.
   * @param registry - Filter registry, created from the container when omitted.
   * @param showStackTrace - Whether the stack trace goes into the response.
   * @param fallback - What answers an error no filter handled. When
   *   omitted, the handler's own `{ code, error }` response is sent.
   */
  constructor(
    container?: interfaces.Container,
    registry?: ExceptionFilterRegistry,
    showStackTrace: boolean = false,
    fallback?: ExceptionFallback,
  ) {
    this.container = container;
    this.registry = registry;
    this.showStackTrace = showStackTrace;
    this.fallback = fallback;

    if (container) {
      try {
        this.logger = container.get(Logger);
        if (!this.registry) {
          // Try to get registry from container or create new one
          if (container.isBound(ExceptionFilterRegistry)) {
            this.registry = container.get(ExceptionFilterRegistry);
          } else {
            this.registry = new ExceptionFilterRegistry(container, this.logger);
            this.registry.initialize();
          }
        }
      } catch (error) {
        // Container not available or Logger not bound - use fallback
        console.warn("Exception filter registry not available:", error);
      }
    }
  }

  /**
   * Express error handler middleware function
   */
  handle = async (
    error: Error,
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    // Store error on request for flow tracking (if not already stored)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    if (!(req as any).__expressotsFlowError) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (req as any).__expressotsFlowError =
        error instanceof Error ? error : new Error(String(error));
    }

    // Build exception context
    const context: ExceptionContext = {
      request: req,
      response: res,
      next,
      route: req.route?.path,
      method: req.method,
      showStackTrace: this.showStackTrace,
    };

    // Try to get HttpContext from request if available
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      if ((req as any).httpContext) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        context.httpContext = (req as any).httpContext as IHttpContext;
      }
    } catch {
      // HttpContext not available
    }

    // Try to extract controller and handler from request metadata (most reliable)
    // This is attached by the handlerFactory during handler execution
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let controllerConstructor = (req as any).__expressotsController;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let methodName = (req as any).__expressotsMethod;

      // Fallback: Try to extract from route stack if not on request
      if (!controllerConstructor) {
        const route = req.route;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        if (route && (route as any).stack) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const stack = (route as any).stack as Array<{ handle?: unknown }>;

          // Traverse the stack to find the handler with ExpressoTS metadata
          // The handler is typically the last layer in the stack
          let handler: unknown = null;
          for (let i = stack.length - 1; i >= 0; i--) {
            const layer = stack[i];
            if (layer && layer.handle) {
              const potentialHandler = layer.handle as ExpressoTSHandler;
              // Check if this handler has ExpressoTS metadata
              if (potentialHandler && potentialHandler.__expressotsController) {
                handler = potentialHandler;
                break;
              }
              // If no metadata found yet, use this as fallback
              if (!handler) {
                handler = potentialHandler;
              }
            }
          }

          if (handler) {
            const handlerWithMetadata = handler as ExpressoTSHandler;
            controllerConstructor = handlerWithMetadata.__expressotsController;
            methodName = handlerWithMetadata.__expressotsMethod;
          }
        }
      }

      if (controllerConstructor) {
        // Set controller constructor (required for filter extraction)
        context.controller = controllerConstructor;
        // Extract handler method name
        const handlerMethodName = methodName || "unknownHandler";
        context.handler = handlerMethodName;
        // Store controller constructor for filter extraction (redundant but kept for compatibility)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (context as any).__controllerConstructor = controllerConstructor;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (context as any).__methodName = methodName;
      } else {
        // Fallback: use path-based extraction
        // Note: context.controller remains undefined as we don't have the constructor
        // The handler name is still set for logging purposes
        context.handler = req.route?.path || req.path || "unknownHandler";
      }
    } catch (error) {
      // Could not extract controller info, use path-based fallback
      // Note: context.controller remains undefined as we don't have the constructor
      context.handler = req.path || "unknownHandler";

      if (this.logger) {
        this.logger.warn(
          `Could not extract controller/handler info: ${error}. Using path-based fallback.`,
          "exception-handler",
        );
      }
    }

    // Get route-specific filters (method-level, then controller-level)
    const routeFilters = this.getRouteFilters(req, error);

    // Get exception-type filters from registry
    let exceptionFilters: Array<IExceptionFilter> = [];
    if (this.registry) {
      exceptionFilters = this.registry.getFilters(error);
    }

    // Combine filters (route-specific first, then exception-type)
    const allFilters = [...routeFilters, ...exceptionFilters];

    if (allFilters.length > 0) {
      // Execute filters
      await this.executeFilters(allFilters, error, context);
    } else {
      // Fallback to default handler
      this.defaultHandler(error, context);
    }
  };

  /**
   * Get the route's exception filters that fit the error: those of the
   * method (highest priority), then those of the controller. A filter
   * whose `@Catch()` does not name the error is left out.
   */
  private getRouteFilters(
    req: Request,
    exception: Error,
  ): Array<IExceptionFilter> {
    const filters: Array<IExceptionFilter> = [];

    if (!this.container) {
      return filters;
    }

    try {
      // First, try to get controller and method from request metadata (most reliable)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let controllerConstructor = (req as any).__expressotsController;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let methodName = (req as any).__expressotsMethod;

      // Fallback: Try to extract from route stack if not on request
      if (!controllerConstructor) {
        const route = req.route;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        if (route && (route as any).stack) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const stack = (route as any).stack as Array<{ handle?: unknown }>;

          // Traverse the stack to find the handler with ExpressoTS metadata
          // The handler is typically the last layer in the stack
          let handler: unknown = null;
          for (let i = stack.length - 1; i >= 0; i--) {
            const layer = stack[i];
            if (layer && layer.handle) {
              const potentialHandler = layer.handle as ExpressoTSHandler;
              // Check if this handler has ExpressoTS metadata
              if (potentialHandler && potentialHandler.__expressotsController) {
                handler = potentialHandler;
                break;
              }
              // If no metadata found yet, use this as fallback
              if (!handler) {
                handler = potentialHandler;
              }
            }
          }

          if (handler) {
            const handlerWithMetadata = handler as ExpressoTSHandler;
            controllerConstructor = handlerWithMetadata.__expressotsController;
            methodName = handlerWithMetadata.__expressotsMethod;
          }
        }
      }

      if (controllerConstructor) {
        // Get method-level filters (highest priority)
        // Method filters are stored on the controller constructor with the method name as key
        const methodFilters = filtersThatFit(
          Reflect.getMetadata(
            EXCEPTION_FILTER_METADATA_KEY.methodExceptionFilters,
            controllerConstructor,
            methodName,
          ),
          exception,
        );

        for (const FilterClass of methodFilters) {
          try {
            const filterInstance = this.instantiateFilter(FilterClass);
            if (filterInstance) {
              filters.push(filterInstance);
            }
          } catch (error) {
            // Could not instantiate filter
            if (this.logger) {
              this.logger.warn(
                `Failed to instantiate method-level filter ${FilterClass.name}: ${error}`,
                "exception-handler",
              );
            }
          }
        }

        // Get controller-level filters (added after method-level filters)
        // Controller filters are stored directly on the controller constructor
        const controllerFilters = filtersThatFit(
          Reflect.getMetadata(
            EXCEPTION_FILTER_METADATA_KEY.controllerExceptionFilters,
            controllerConstructor,
          ),
          exception,
        );

        for (const FilterClass of controllerFilters) {
          try {
            const filterInstance = this.instantiateFilter(FilterClass);
            if (filterInstance) {
              // Only add if not already added (avoid duplicates)
              if (!filters.some((f) => f.constructor === FilterClass)) {
                filters.push(filterInstance);
              }
            }
          } catch (error) {
            // Could not instantiate filter
            if (this.logger) {
              this.logger.warn(
                `Failed to instantiate controller-level filter ${FilterClass.name}: ${error}`,
                "exception-handler",
              );
            }
          }
        }
      }
    } catch (error) {
      // Could not extract route filters
      if (this.logger) {
        this.logger.warn(
          `Failed to extract route filters: ${error}`,
          "exception-handler",
        );
      }
    }

    return filters;
  }

  /**
   * Instantiate an exception filter, trying container first, then direct instantiation
   */
  private instantiateFilter(
    FilterClass: FilterConstructor,
  ): IExceptionFilter | null {
    try {
      if (this.container!.isBound(FilterClass)) {
        return this.container!.get<IExceptionFilter>(FilterClass);
      } else {
        // Try to instantiate directly
        const instance = new FilterClass();
        // Try to inject dependencies if possible
        interface FilterWithLogger {
          logger?: Logger;
        }
        interface FilterWithReport {
          report?: unknown;
        }
        if (
          this.container!.isBound(Logger) &&
          (instance as FilterWithLogger).logger === undefined
        ) {
          (instance as FilterWithLogger).logger = this.container!.get(Logger);
        }
        // Try to inject Report provider if available
        try {
          if (
            this.container!.isBound("Report") &&
            (instance as FilterWithReport).report === undefined
          ) {
            (instance as FilterWithReport).report =
              this.container!.get("Report");
          }
        } catch {
          // Report not available, skip
        }
        return instance;
      }
    } catch (error) {
      if (this.logger) {
        this.logger.warn(
          `Failed to instantiate filter ${FilterClass.name}: ${error}`,
          "exception-handler",
        );
      }
      return null;
    }
  }

  /**
   * Execute exception filters in order
   */
  private async executeFilters(
    filters: Array<IExceptionFilter>,
    exception: Error,
    context: ExceptionContext,
  ): Promise<void> {
    for (const filter of filters) {
      try {
        await filter.catch(exception, context);
        // If filter handled the exception (response sent), stop processing
        if (context.response.headersSent) {
          return;
        }
      } catch (filterError) {
        // Log filter error but continue to next filter
        if (this.logger) {
          this.logger.error(
            `Exception filter ${filter.constructor.name} threw an error: ${filterError}`,
            "exception-handler",
          );
        } else {
          console.error(`Exception filter error:`, filterError);
        }
      }
    }

    // If no filter handled it, use default
    if (!context.response.headersSent) {
      this.defaultHandler(exception, context);
    }
  }

  /**
   * Default error handler (fallback)
   */
  private defaultHandler(exception: Error, context: ExceptionContext): void {
    if (context.response.headersSent) {
      return;
    }

    // Show error suggestions if enabled
    // Get config from logger if available, otherwise use default
    let suggestionsConfig = getDefaultSuggestionsConfig();
    if (this.logger) {
      try {
        const loggerConfig = (
          this.logger as {
            getConfig?: () => { suggestions?: Partial<SuggestionsConfig> };
          }
        ).getConfig?.();
        if (loggerConfig?.suggestions) {
          suggestionsConfig = {
            ...suggestionsConfig,
            ...loggerConfig.suggestions,
          };
        }
      } catch {
        // If getConfig fails, use default config
      }
    }

    if (suggestionsConfig.enabled && this.logger) {
      const hints = getErrorHints(
        exception,
        {
          path: context.request.path,
          method: context.method,
          statusCode:
            exception instanceof AppError
              ? exception.statusCode
              : StatusCode.InternalServerError,
        },
        suggestionsConfig,
      );

      if (hints.length > 0) {
        const suggestionsText = formatSuggestions(hints);
        this.logger.info(suggestionsText, "exception-handler");
      }
    }

    if (this.fallback) {
      this.fallback(exception, context.request, context.response, context.next);
      return;
    }

    if (exception instanceof AppError) {
      const responseBody: Record<string, unknown> = {
        code: exception.statusCode,
        error: exception.message,
      };

      // Include stack trace if showStackTrace is enabled
      if (this.showStackTrace && exception.stack) {
        responseBody.stack = exception.stack;
      }

      context.response.status(exception.statusCode).json(responseBody);
    } else {
      const responseBody: Record<string, unknown> = {
        code: StatusCode.InternalServerError,
        error: "An unexpected error occurred.",
      };

      // Include stack trace if showStackTrace is enabled
      if (this.showStackTrace && exception.stack) {
        responseBody.stack = exception.stack;
      }

      context.response
        .status(StatusCode.InternalServerError)
        .json(responseBody);
    }
  }
}
