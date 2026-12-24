/**
 * The life cycle, as v4's `IBootstrap` and `IShutdown`: a provider that
 * lives once per application may have either method. Each is called once per
 * instance, also when two tokens name it.
 */

/**
 * Runs once before the first request: connect, warm a cache. Dependencies
 * run theirs first. A failure answers every request with 503 (EXP4003). One
 * that fails closes what it had opened itself: its `shutdown()` is not called.
 * A singleton that a request makes first, because its `inject()` is under a
 * condition, gets neither method: list it in a module, so `createApp()` makes it.
 * @public API
 */
export interface Bootstrap {
  bootstrap(): unknown;
}

/**
 * Runs once when the application stops, in the reverse order: close what
 * `bootstrap()` opened. It runs only where the start got past the provider:
 * its `bootstrap()` finished, or it has none.
 * @public API
 */
export interface Shutdown {
  shutdown(): unknown;
}
