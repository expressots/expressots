/**
 * Stores of instances by scope name. The container no longer uses it: it
 * refuses a class with a custom scope instead of keeping an instance of it
 * (EXP4013).
 *
 * @deprecated It stays for code that imports it, and has only what that code
 * puts in it.
 *
 * @layer internal
 * @audience framework-developers
 * @concept scope-management
 *
 * There is one store for each scope name, and a store has one instance for
 * each binding. All requests and all users share it until `clearScope(name)`
 * is called. A name has no values: `"tenant"` is one store, not one for each
 * tenant.
 *
 * To keep something apart by tenant, pass the tenant's id as an argument to a
 * service registered with `@provideSingleton()`.
 *
 * @public API
 */
export class ScopeRegistry {
  private stores = new Map<string, Map<number, unknown>>();

  /**
   * Get or create a scope store for the given scope name.
   *
   * @param scopeName - The name of the custom scope
   * @returns The one store of that name: instances by binding id
   *
   * @public API
   */
  public getScopeStore(scopeName: string): Map<number, unknown> {
    if (!this.stores.has(scopeName)) {
      this.stores.set(scopeName, new Map());
    }
    return this.stores.get(scopeName)!;
  }

  /**
   * Check if a scope store exists for the given scope name.
   * @param scopeName - The name of the custom scope
   * @returns True if the scope store exists, false otherwise
   */
  public hasScope(scopeName: string): boolean {
    return this.stores.has(scopeName);
  }

  /**
   * Clear all instances from a specific scope store, for the whole process.
   * Not at the end of a request: other requests use the same store.
   * @param scopeName - The name of the custom scope to clear
   */
  public clearScope(scopeName: string): void {
    const store = this.stores.get(scopeName);
    if (store) {
      store.clear();
    }
  }

  /**
   * Remove a scope store entirely.
   * @param scopeName - The name of the custom scope to remove
   */
  public removeScope(scopeName: string): void {
    this.stores.delete(scopeName);
  }

  /**
   * Clear all scope stores.
   */
  public clearAll(): void {
    this.stores.clear();
  }

  /**
   * Get all registered scope names.
   * @returns Array of scope names
   */
  public getScopeNames(): Array<string> {
    return Array.from(this.stores.keys());
  }
}

/**
 * Global scope registry instance.
 * The container no longer uses it, so clearing a scope has no effect on it.
 * @deprecated See {@link ScopeRegistry}.
 * @internal
 */
export const globalScopeRegistry = new ScopeRegistry();
