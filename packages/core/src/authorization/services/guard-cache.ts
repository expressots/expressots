import { injectable } from "../../di/inversify.js";
import type { GuardResult } from "../guard.interface.js";
import type { IGuardCache } from "./guard-cache.interface.js";

/**
 * Implementation of guard result caching
 * Caches results per scope, which is one request's alone
 * Note: This is bound manually in setupAuthorization() to allow user overrides
 *
 * Do not extend it for a cache of your own: while this class or one that
 * extends it is bound, GuardExecutor keeps the results with the request itself
 * and calls no method here. Implement IGuardCache instead.
 */
@injectable()
export class GuardCache implements IGuardCache {
  // Scope -> Cache Key -> Result
  private cache = new Map<string, Map<string, GuardResult>>();

  /**
   * Get cached guard result
   */
  get(scope: string, key: string): GuardResult | null {
    const scopeCache = this.cache.get(scope);
    if (!scopeCache) {
      return null;
    }
    return scopeCache.get(key) || null;
  }

  /**
   * Set cached guard result
   */
  set(scope: string, key: string, result: GuardResult): void {
    if (!this.cache.has(scope)) {
      this.cache.set(scope, new Map());
    }
    this.cache.get(scope)!.set(key, result);
  }

  /**
   * Clear all cached results for a scope
   */
  clearScope(scope: string): void {
    this.cache.delete(scope);
  }

  /**
   * Clear all cached results
   */
  clear(): void {
    this.cache.clear();
  }
}
