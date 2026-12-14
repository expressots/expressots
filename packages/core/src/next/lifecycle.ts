/**
 * The life cycle, as v4's `IBootstrap` and `IShutdown`: a provider that
 * lives once per application may have either method.
 */

/**
 * Runs once before the first request: connect, warm a cache. Dependencies
 * run theirs first. A failure answers every request with 503 (EXP4003).
 * @public API
 */
export interface Bootstrap {
  bootstrap(): unknown;
}

/**
 * Runs once when the application stops, in the reverse order: close what
 * `bootstrap()` opened.
 * @public API
 */
export interface Shutdown {
  shutdown(): unknown;
}
