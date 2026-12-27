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
import { GlobalExceptionFilter } from "./filters/global-exception.filter.js";
import {
  ensureJsonType,
  isUndecodablePath,
  isWithheld,
  messageOf,
  setRefusalHeaders,
  stackWithoutText,
  statusOfError,
  textOf,
} from "./problem.js";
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

/** A filter to ask, and the class it is known by. */
interface FoundFilter {
  filter: IExceptionFilter;
  type?: unknown;
}

/**
 * Whether middleware refused the request with a message for the client, as
 * the body parser does with broken JSON: a 4xx error marked `expose`, or the
 * router with a path it cannot decode. The status alone is not enough: the
 * error of an HTTP client carries the one another server answered with.
 */
function isRefusedRequest(error: unknown): boolean {
  return (
    isUndecodablePath(error) ||
    ((error as { expose?: unknown } | null | undefined)?.expose === true &&
      statusOfError(error) < 500)
  );
}

/**
 * How long nothing may be sent of an answer somebody may still be sending,
 * in milliseconds, before it is taken for one that nobody will end.
 */
const QUIET_LIMIT = 60_000;

/**
 * The same when its sender has failed, but `res.end` is a middleware's own:
 * compression and sessions end a complete answer a little later.
 */
const LATE_END_LIMIT = 1_000;

/**
 * Set on a response by the adapter when an interceptor has failed, a timeout
 * for example, while the handler or its stream still sends the answer. A
 * registered symbol: the adapter names the same one.
 */
const SENDING = Symbol.for("expressots.response.sending");

/**
 * How long to wait for the rest of an answer that was begun, `0` when nobody
 * will send it.
 */
function quietLimit(response: Response, senderFailed: boolean): number {
  if (!senderFailed || (response as { [SENDING]?: boolean })[SENDING]) {
    return QUIET_LIMIT;
  }
  return Object.prototype.hasOwnProperty.call(response, "end")
    ? LATE_END_LIMIT
    : 0;
}

/** Call `end` once the response has sent nothing for `limit` milliseconds. */
function endWhenQuiet(
  response: Response,
  limit: number,
  end: () => void,
): void {
  let sent = response.socket?.bytesWritten;
  const timer = setInterval(() => {
    const { bytesWritten, writableLength } = response.socket ?? {};
    // Bytes that wait for a slow client are not quiet.
    if (bytesWritten !== sent || writableLength) {
      sent = bytesWritten;
      return;
    }
    clearInterval(timer);
    end();
  }, limit);
  timer.unref?.();
  response.once?.("close", () => clearInterval(timer));
}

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
        error instanceof Error ? error : new Error(textOf(error));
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

    await this.executeFilters(error, context, next);
  };

  /**
   * The filters that fit an error, in the order they are asked: the
   * route's, then those the registry found.
   */
  private findFilters(req: Request, error: Error): Array<FoundFilter> {
    const found = this.getRouteFilters(req, error);
    for (const filter of this.registry?.getFilters(error) ?? []) {
      found.push({ filter, type: this.registry?.classOf?.(filter) });
    }
    return found;
  }

  /**
   * Get the route's exception filters that fit the error: those of the
   * method (highest priority), then those of the controller. A filter
   * whose `@Catch()` does not name the error is left out.
   */
  private getRouteFilters(req: Request, exception: Error): Array<FoundFilter> {
    const filters: Array<FoundFilter> = [];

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
              filters.push({ filter: filterInstance, type: FilterClass });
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
              filters.push({ filter: filterInstance, type: FilterClass });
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
   * Ask the filters in order, each once, until one has answered.
   *
   * `context.next()` leaves the error to the next filter, as sending
   * nothing does. Given another error, it goes on with that one: the
   * filters that fit it are asked, less those already asked.
   *
   * An answer that was begun and that nobody will end is handed to Express,
   * which closes the connection, as it does without filters.
   */
  private async executeFilters(
    error: Error,
    context: ExceptionContext,
    next: NextFunction,
  ): Promise<void> {
    const { request, response } = context;
    let exception = error;

    // Whether whoever began the answer has failed. Half an answer is out
    // when the first filter is asked: its sender did.
    let senderFailed = response.headersSent;
    let settled = false;
    const settle = (passed?: unknown): void => {
      if (settled) return;
      settled = true;
      const end = (): void => {
        if (response.writableEnded || response.destroyed) return;
        // Without an error Express would leave the connection open.
        next(passed instanceof Error ? passed : error);
      };
      const limit = quietLimit(response, senderFailed);
      if (limit === 0) end();
      else if (!response.writableEnded) endWhenQuiet(response, limit, end);
    };

    // Express's own `next(error)` would answer the request here and now,
    // while the next filter is asked, and the two answers end in a closed
    // connection. It is right for one case only: half an answer is out,
    // and Express has to end it.
    context.next = ((passed?: Error) => {
      if (response.headersSent) {
        senderFailed = true;
        settle(passed);
      } else if (passed) exception = passed;
    }) as NextFunction;

    const asked = new Set<unknown>();
    let filters = this.findFilters(request, exception);
    for (let i = 0; i < filters.length; i++) {
      const { filter, type } = filters[i];
      if (asked.has(filter) || (type && asked.has(type))) continue;
      asked.add(filter);
      if (type) asked.add(type);

      // With problem documents on, a request that middleware refused keeps
      // its status. The framework's catch-all filter answers 500 to all.
      if (
        this.fallback &&
        filter.constructor === GlobalExceptionFilter &&
        isRefusedRequest(exception)
      ) {
        this.fallback(exception, request, response, next);
        return;
      }

      const current = exception;
      try {
        await filter.catch(exception, context);
        // If filter handled the exception (response sent), stop processing
        if (context.response.headersSent) {
          settle();
          return;
        }
      } catch (filterError) {
        senderFailed ||= response.headersSent;
        // Log filter error but continue to next filter
        if (this.logger) {
          this.logger.error(
            `Exception filter ${filter.constructor.name} threw an error: ${textOf(filterError)}`,
            "exception-handler",
          );
        } else {
          console.error(`Exception filter error:`, filterError);
        }
      }

      if (exception !== current) {
        filters = this.findFilters(request, exception);
        i = -1;
      }
    }

    // If no filter handled it, use default
    if (response.headersSent) settle();
    else this.defaultHandler(exception, context, next);
  }

  /**
   * Default error handler (fallback)
   */
  private defaultHandler(
    exception: Error,
    context: ExceptionContext,
    next: NextFunction,
  ): void {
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
      this.fallback(exception, context.request, context.response, next);
      return;
    }

    ensureJsonType(context.response, "application/json");
    if (exception instanceof AppError) {
      const responseBody: Record<string, unknown> = {
        code: exception.statusCode,
        error: exception.message,
      };

      // Include stack trace if showStackTrace is enabled
      if (this.showStackTrace && exception.stack) {
        responseBody.stack = exception.stack;
      }

      setRefusalHeaders(context.response, exception.statusCode);
      context.response.status(exception.statusCode).json(responseBody);
    } else {
      const responseBody: Record<string, unknown> = {
        code: StatusCode.InternalServerError,
        error: "An unexpected error occurred.",
      };

      // Include stack trace if showStackTrace is enabled
      if (this.showStackTrace && exception?.stack) {
        responseBody.stack = isWithheld(exception)
          ? stackWithoutText(exception.stack, messageOf(exception)).join("\n")
          : exception.stack;
      }

      context.response
        .status(StatusCode.InternalServerError)
        .json(responseBody);
    }
  }
}
