import { Scope } from "../constants/literal_types.js";
import type { interfaces } from "../interfaces/interfaces.js";
import { describeRequester } from "../planning/describe_request.js";
import { isPromise } from "../utils/async.js";
import { customScopeError } from "./custom-scope.js";

/**
 * The instance that the scope of a binding keeps, or null when it has none.
 *
 * Every instance that a container hands out comes through here, so this is
 * where a custom scope is refused, whichever container has the binding and
 * whenever it was bound. No instance is made or kept for one.
 *
 * @param request - Who asks, for the refusal to name.
 * @throws FrameworkError EXP4013 for a custom scope.
 */
export const tryGetFromScope = <T>(
  requestScope: interfaces.RequestScope,
  binding: interfaces.Binding<T>,
  request?: interfaces.Request,
): T | Promise<T> | null => {
  if (binding.scope === Scope.Singleton) {
    return binding.activated ? binding.cache : null;
  }
  if (binding.scope === Scope.Request) {
    return requestScope.has(binding.id)
      ? (requestScope.get(binding.id) as T | Promise<T>)
      : null;
  }
  if (binding.scope === Scope.Transient) {
    return null;
  }
  throw customScopeError(
    [binding],
    request && describeRequester(request.parentRequest, request.target),
  );
};

/** Keep `result` in the scope of its binding, and return what to hand out. */
export const saveToScope = <T>(
  requestScope: interfaces.RequestScope,
  binding: interfaces.Binding<T>,
  result: T | Promise<T>,
): T | Promise<T> => {
  if (binding.scope === Scope.Singleton) {
    return _saveToSingletonScope(binding, result);
  }
  if (binding.scope === Scope.Request) {
    _saveToRequestScope(requestScope, binding, result);
    return result;
  }
  if (binding.scope === Scope.Transient) {
    return result;
  }
  // `inScope()` was called while the instance was made.
  throw customScopeError([binding]);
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
