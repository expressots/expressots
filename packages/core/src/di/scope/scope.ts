import { Scope } from "../constants/literal_types.js";
import type { interfaces } from "../interfaces/interfaces.js";
import { isPromise } from "../utils/async.js";
import { globalScopeRegistry } from "./scope-registry.js";

/**
 * Check if a scope name is a built-in scope.
 * @param scope - The scope name to check
 * @returns True if it's a built-in scope, false otherwise
 */
const isBuiltInScope = (scope: string): boolean => {
  return (
    scope === Scope.Singleton ||
    scope === Scope.Request ||
    scope === Scope.Transient
  );
};

export const tryGetFromScope = <T>(
  requestScope: interfaces.RequestScope,
  binding: interfaces.Binding<T>,
): T | Promise<T> | null => {
  // Handle Singleton scope
  if (binding.scope === Scope.Singleton && binding.activated) {
    return binding.cache!;
  }

  // Handle Request scope
  if (binding.scope === Scope.Request && requestScope.has(binding.id)) {
    return requestScope.get(binding.id) as T | Promise<T>;
  }

  // Handle custom scopes
  if (!isBuiltInScope(binding.scope)) {
    const customScopeStore = globalScopeRegistry.getScopeStore(binding.scope);
    if (customScopeStore.has(binding.id)) {
      return customScopeStore.get(binding.id) as T | Promise<T>;
    }
  }

  return null;
};

/** Keep `result` in the scope of its binding, and return what to hand out. */
export const saveToScope = <T>(
  requestScope: interfaces.RequestScope,
  binding: interfaces.Binding<T>,
  result: T | Promise<T>,
): T | Promise<T> => {
  // Handle Singleton scope
  if (binding.scope === Scope.Singleton) {
    return _saveToSingletonScope(binding, result);
  }

  // Handle Request scope
  if (binding.scope === Scope.Request) {
    _saveToRequestScope(requestScope, binding, result);
    return result;
  }

  // Handle custom scopes
  if (!isBuiltInScope(binding.scope)) {
    const customScopeStore = globalScopeRegistry.getScopeStore(binding.scope);
    if (!customScopeStore.has(binding.id)) {
      const saved = isPromise<T>(result)
        ? _untilItRejects(customScopeStore, binding.id, result)
        : result;
      customScopeStore.set(binding.id, saved);
      return saved;
    }
  }

  return result;
};

/**
 * The promise to keep in a custom scope and to hand out, as for a singleton.
 * When it rejects it leaves the store, so the next request tries again.
 */
const _untilItRejects = <T>(
  store: Map<number, unknown>,
  id: number,
  asyncResult: Promise<T>,
): Promise<T> => {
  const saved: Promise<T> = Promise.resolve(asyncResult).catch(
    (ex: unknown) => {
      // After clearScope() the store can hold another attempt.
      if (store.get(id) === saved) {
        store.delete(id);
      }
      throw ex;
    },
  );
  return saved;
};

const _saveToRequestScope = <T>(
  requestScope: interfaces.RequestScope,
  binding: interfaces.Binding<T>,
  result: T | Promise<T>,
): void => {
  if (!requestScope.has(binding.id)) {
    requestScope.set(binding.id, result);
  }
};

const _saveToSingletonScope = <T>(
  binding: interfaces.Binding<T>,
  result: T | Promise<T>,
): T | Promise<T> => {
  const saved = isPromise<T>(result)
    ? _saveAsyncResultToSingletonScope(binding, result, binding.cache)
    : result;

  // store in cache if scope is singleton
  binding.cache = saved;
  binding.activated = true;

  return saved;
};

/**
 * The promise to hand out. It is the only one that rejects when the creation
 * fails: who handles it has handled the error, and when nobody does, Node
 * reports it.
 *
 * @param before - What the binding held: the value of a constant, else null.
 */
const _saveAsyncResultToSingletonScope = async <T>(
  binding: interfaces.Binding<T>,
  asyncResult: Promise<T>,
  before: T | Promise<T> | null,
): Promise<T> => {
  try {
    const result = await asyncResult;

    binding.cache = result;
    return result;
  } catch (ex: unknown) {
    // allow binding to retry in future
    binding.cache = before;
    binding.activated = false;

    throw ex;
  }
};
