import type { GuardResult } from "../guard.interface.js";

/**
 * Interface for guard result caching. Bind your own as "IGuardCache" before
 * setupAuthorization().
 *
 * A scope is one request's alone: an opaque string, not the request's ID nor a
 * tenant's. When the response of that request closes, answered or abandoned,
 * the framework calls `clearScope()` with it once and does not use it again.
 *
 * Implement this interface, do not extend `GuardCache`: the framework takes a
 * class that extends it for its own cache and calls none of its methods. To
 * reuse what `GuardCache` does, keep one in a field and pass the calls on.
 */
export interface IGuardCache {
  /**
   * Get cached guard result
   * @param scope - The request's scope, an opaque string
   * @param key - Cache key
   * @returns Cached result or null if not found
   */
  get(scope: string, key: string): GuardResult | null;

  /**
   * Set cached guard result
   * @param scope - The request's scope
   * @param key - Cache key
   * @param result - Guard result to cache
   */
  set(scope: string, key: string, result: GuardResult): void;

  /**
   * Clear all cached results for a scope. Called once for each request that
   * was given one, when its response closes. An error is logged, not thrown.
   * @param scope - The request's scope
   */
  clearScope(scope: string): void;

  /**
   * Clear all cached results. Nothing in the framework calls it
   */
  clear(): void;
}
