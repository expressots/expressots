import "reflect-metadata";
import { inject, injectable, Container, interfaces } from "../di/inversify.js";
import { Logger } from "../provider/logger/logger.provider.js";
import type {
  IExceptionFilter,
  ExceptionFilterMetadata,
  ErrorConstructor,
} from "./exception-filter.interface.js";
import {
  EXCEPTION_FILTER_METADATA_KEY,
  FILTER_MARK,
} from "./exception-filter-constants.js";

type ExceptionConstructor = ErrorConstructor;

/** Filters by the error class they name, in the order they were added. */
type FiltersByType = Map<ExceptionConstructor, Array<IExceptionFilter>>;

/**
 * Helper to check if a value is a constructor function
 */
function isConstructor(value: unknown): value is ExceptionConstructor {
  return (
    typeof value === "function" &&
    value.prototype &&
    value.prototype.constructor === value
  );
}

function add(
  filters: FiltersByType,
  type: ExceptionConstructor,
  filter: IExceptionFilter,
): void {
  const known = filters.get(type);
  if (known) known.push(filter);
  else filters.set(type, [filter]);
}

/**
 * Append the filters that fit an error to `found`, each once: those of
 * its own class, then of each parent, then those that catch everything.
 */
function collect(
  filters: FiltersByType,
  exception: Error,
  found: Array<IExceptionFilter>,
): void {
  // What was thrown can be any value, an object without a class included.
  let type: unknown = (exception as Error | null | undefined)?.constructor;
  while (type !== Error && isConstructor(type)) {
    append(filters.get(type), found);
    type = Object.getPrototypeOf(type);
  }
  append(filters.get(Error), found);
}

function append(
  filters: Array<IExceptionFilter> | undefined,
  found: Array<IExceptionFilter>,
): void {
  if (!filters) return;
  for (const filter of filters) {
    if (!found.includes(filter)) found.push(filter);
  }
}

/**
 * Registry for managing exception filters with automatic discovery
 * Supports exception type inheritance matching
 *
 * The application's filters are asked before the framework's, whichever
 * names the closer type. A filter that a `@UseFilters()` names belongs to
 * its route: elsewhere it is asked before the framework only for errors
 * the framework has no filter for.
 */
@injectable()
export class ExceptionFilterRegistry {
  /** The application's, asked first. */
  private filters: FiltersByType = new Map();
  /** The framework's, asked last. */
  private builtInFilters: FiltersByType = new Map();
  /** The class each filter was found by. */
  private classes = new Map<IExceptionFilter, NewableFunction>();
  private initialized = false;

  constructor(
    @inject(Container) private container: interfaces.Container,
    @inject(Logger) private logger: Logger,
  ) {}

  /**
   * Initialize the registry by auto-discovering all filters decorated with @Catch
   * This should be called after the container is fully configured
   */
  initialize(): void {
    if (this.initialized) {
      return;
    }

    try {
      // Get all filters registered via @Catch decorator
      const filterMetadata =
        (Reflect.getMetadata(
          EXCEPTION_FILTER_METADATA_KEY.exceptionFilter,
          Reflect,
        ) as Array<ExceptionFilterMetadata>) || [];

      filterMetadata.forEach(({ exceptionTypes, filter }) => {
        try {
          // Try to get filter from container (if @provide() decorated)
          let filterInstance: IExceptionFilter;

          if (this.container.isBound(filter)) {
            filterInstance = this.container.get<IExceptionFilter>(filter);
          } else {
            // Create instance manually if not in container
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            filterInstance = new (filter as any)();
            // Try to inject dependencies if possible
            if (this.container.isBound(Logger)) {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              (filterInstance as any).logger = this.container.get(Logger);
            }
            if (this.container.isBound("Report")) {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              (filterInstance as any).report = this.container.get("Report");
            }
          }

          this.classes.set(filterInstance, filter);
          const builtIn = Reflect.hasOwnMetadata(FILTER_MARK.builtIn, filter);
          const onRoute = Reflect.hasOwnMetadata(FILTER_MARK.onRoute, filter);

          // The framework's filters were declared first, when this package
          // was loaded, so their types are known by now.
          exceptionTypes.forEach((exceptionType) => {
            const last =
              builtIn || (onRoute && this.builtInFilters.has(exceptionType));
            add(
              last ? this.builtInFilters : this.filters,
              exceptionType,
              filterInstance,
            );
          });
        } catch (error) {
          this.logger.warn(
            `Failed to register exception filter ${filter.name}: ${error}`,
            "exception-filter-registry",
          );
        }
      });

      this.initialized = true;
    } catch (error) {
      this.logger.error(
        `Failed to initialize exception filter registry: ${error}`,
        "exception-filter-registry",
      );
    }
  }

  /**
   * Get the filters for an error, in the order they are asked: the
   * application's, then the framework's. Within each the closest type goes
   * first, since a filter for a parent class handles its children too.
   * @param exception - The exception instance
   * @returns Array of matching exception filters
   */
  getFilters(exception: Error): Array<IExceptionFilter> {
    const found: Array<IExceptionFilter> = [];
    if (this.filters.size > 0) collect(this.filters, exception, found);
    collect(this.builtInFilters, exception, found);
    return found;
  }

  /**
   * The class a filter was found by. A `@UseFilters()` makes an instance of
   * its own, so the class says that both are the same filter. One that was
   * given to {@link registerFilter} is only itself.
   * @internal
   */
  classOf(filter: IExceptionFilter): NewableFunction | undefined {
    return this.classes.get(filter);
  }

  /**
   * Manually register a filter for specific exception types
   * Useful for programmatic registration. It is asked before the
   * framework's filters, on every route.
   * @param exceptionTypes - Exception types to register for
   * @param filter - Filter instance
   */
  registerFilter(
    exceptionTypes: Array<ErrorConstructor>,
    filter: IExceptionFilter,
  ): void {
    for (const exceptionType of exceptionTypes) {
      add(this.filters, exceptionType, filter);
    }
  }

  /**
   * Clear all registered filters
   */
  clear(): void {
    this.filters.clear();
    this.builtInFilters.clear();
    this.classes.clear();
    this.initialized = false;
  }
}
