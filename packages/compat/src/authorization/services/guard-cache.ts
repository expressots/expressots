import { FrameworkError } from "@expressots/core-v5/diagnostics";
import {
  injectable,
  type Container,
  type interfaces,
} from "../../di/inversify.js";
import { listNames } from "../../utils/list-names.js";
import type { GuardResult } from "../guard.interface.js";
import type { IGuardCache } from "./guard-cache.interface.js";

/**
 * Implementation of guard result caching
 * Caches results per scope, which is one request's alone
 * Note: This is bound manually in setupAuthorization() to allow user overrides
 *
 * Do not extend it for a cache of your own: while this class is bound,
 * GuardExecutor keeps the results with the request itself and calls no method
 * here. A subclass that overrides one is refused (EXP4019). Implement
 * IGuardCache instead.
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

/** The methods an own cache would have, and GuardExecutor does not call here. */
const NEVER_CALLED = ["get", "set", "clearScope"] as const;

/**
 * Refuse a cache that extends {@link GuardCache} and overrides a method: it is
 * taken for the built-in cache, so the method would never be called.
 *
 * @param cache - The cache, or the prototype of its class.
 * @throws FrameworkError EXP4019.
 */
export function refuseOverrides(cache: unknown): void {
  if (!(cache instanceof GuardCache)) return;
  const overridden = NEVER_CALLED.filter(
    (method) => cache[method] !== GuardCache.prototype[method],
  );
  if (overridden.length === 0) return;
  const name = cache.constructor.name || "A class";
  throw new FrameworkError(
    `${name} extends GuardCache and overrides ${listNames(overridden.map((method) => `${method}()`))}, which nothing calls.`,
    "EXP4019",
    {
      requestedBy: name,
      why: "a class that extends GuardCache is taken for the built-in cache, whose results are kept with each request.",
      fix: "implement IGuardCache; do not extend GuardCache.",
    },
  );
}

/**
 * {@link refuseOverrides} for what the application bound as `"IGuardCache"`,
 * without making an instance.
 */
export function refuseGuardCacheSubclass(
  container: interfaces.Container,
): void {
  // Optional: a test may stand in for the container.
  const bindings = (container as Container)["_bindingDictionary"]?.getMap();
  for (const { implementationType, cache } of bindings?.get("IGuardCache") ??
    []) {
    refuseOverrides(
      cache ?? (implementationType as NewableFunction | null)?.prototype,
    );
  }
}
