/**
 * Metadata keys for exception filter system
 * These are used by the exception filter decorators and registry
 */
export const EXCEPTION_FILTER_METADATA_KEY = {
  exceptionFilter: "expressots:exception-filter",
  controllerExceptionFilters: "expressots:controller-exception-filters",
  methodExceptionFilters: "expressots:method-exception-filters",
};

/**
 * Marks on a filter class that say where the registry asks it, both read
 * when the registry is filled.
 * @internal
 */
export const FILTER_MARK = {
  /** One of the framework's own filters. */
  builtIn: "expressots:exception-filter:built-in",
  /** Named by a `@UseFilters()`: its place is that route or controller. */
  onRoute: "expressots:exception-filter:on-route",
};
