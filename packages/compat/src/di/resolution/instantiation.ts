import {
  ON_DEACTIVATION_ERROR,
  POST_CONSTRUCT_ERROR,
  PRE_DESTROY_ERROR,
} from "../constants/error_msgs.js";
import { Scope, TargetTypeEnum } from "../constants/literal_types.js";
import * as METADATA_KEY from "../constants/metadata_keys.js";
import { interfaces } from "../interfaces/interfaces.js";
import { Metadata } from "../planning/metadata.js";
import { isPromise, isPromiseOrContainsPromise } from "../utils/async.js";
import { LATE_CREATION, logLateErrors } from "../utils/late_error.js";

interface InstanceCreationInstruction {
  constructorInjections: Array<unknown>;
  propertyInjections: Array<unknown>;
  propertyRequests: Array<interfaces.Request>;
}

interface ResolvedRequests extends InstanceCreationInstruction {
  isAsync: boolean;
}

interface CreateInstanceWithInjectionArg<
  T,
> extends InstanceCreationInstruction {
  constr: interfaces.Newable<T>;
}

function _resolveRequests(
  childRequests: Array<interfaces.Request>,
  resolveRequest: interfaces.ResolveRequestHandler,
): ResolvedRequests {
  const resolved: ResolvedRequests = {
    constructorInjections: [],
    propertyInjections: [],
    propertyRequests: [],
    isAsync: false,
  };
  try {
    for (const childRequest of childRequests) {
      const injection = resolveRequest(childRequest);
      if (childRequest.target.type === TargetTypeEnum.ConstructorArgument) {
        resolved.constructorInjections.push(injection);
      } else {
        resolved.propertyRequests.push(childRequest);
        resolved.propertyInjections.push(injection);
      }
      resolved.isAsync ||= isPromiseOrContainsPromise(injection);
    }
  } catch (error) {
    logLateErrors(
      [...resolved.constructorInjections, ...resolved.propertyInjections],
      LATE_CREATION,
    );
    throw error;
  }
  return resolved;
}

function _createInstance<T>(
  constr: interfaces.Newable<T>,
  childRequests: Array<interfaces.Request>,
  resolveRequest: interfaces.ResolveRequestHandler,
): T | Promise<T> {
  let result: T | Promise<T>;

  if (childRequests.length > 0) {
    const resolved = _resolveRequests(childRequests, resolveRequest);
    const createInstanceWithInjectionsArg: CreateInstanceWithInjectionArg<T> = {
      ...resolved,
      constr,
    };
    if (resolved.isAsync) {
      result = createInstanceWithInjectionsAsync(
        createInstanceWithInjectionsArg,
      );
    } else {
      result = createInstanceWithInjections(createInstanceWithInjectionsArg);
    }
  } else {
    result = new constr();
  }

  return result;
}

function createInstanceWithInjections<T>(
  args: CreateInstanceWithInjectionArg<T>,
): T {
  const instance = new args.constr(...args.constructorInjections);
  args.propertyRequests.forEach((r: interfaces.Request, index: number) => {
    const property = r.target.identifier;
    const injection = args.propertyInjections[index];
    if (!r.target.isOptional() || injection !== undefined) {
      (instance as Record<string | symbol, unknown>)[property] = injection;
    }
  });
  return instance;
}

async function createInstanceWithInjectionsAsync<T>(
  args: CreateInstanceWithInjectionArg<T>,
): Promise<T> {
  let injections: [Array<unknown>, Array<unknown>];
  try {
    // Together: a property that fails while the constructor's arguments are
    // awaited would be a rejection that nothing handles yet.
    injections = await Promise.all([
      possiblyWaitInjections(args.constructorInjections),
      possiblyWaitInjections(args.propertyInjections),
    ]);
  } catch (first) {
    logLateErrors(
      [...args.constructorInjections, ...args.propertyInjections],
      LATE_CREATION,
      first,
    );
    throw first;
  }
  return createInstanceWithInjections<T>({
    ...args,
    constructorInjections: injections[0],
    propertyInjections: injections[1],
  });
}

async function possiblyWaitInjections(
  possiblePromiseinjections: Array<unknown>,
): Promise<Array<unknown>> {
  const injections: Array<unknown> = [];
  for (const injection of possiblePromiseinjections) {
    if (Array.isArray(injection)) {
      injections.push(Promise.all(injection));
    } else {
      injections.push(injection);
    }
  }
  return Promise.all(injections);
}

function _getInstanceAfterPostConstruct<T>(
  constr: interfaces.Newable<T>,
  result: T,
): T | Promise<T> {
  const postConstructResult = _postConstruct(constr, result);

  if (isPromise(postConstructResult)) {
    return postConstructResult.then(
      () => result,
      (e: unknown) => {
        throw _postConstructError(constr, e);
      },
    );
  } else {
    return result;
  }
}

/**
 * The error for a hook that threw or rejected. Code can throw anything, so
 * the value is kept as it was in `cause`.
 */
function _postConstructError<T>(
  constr: interfaces.Newable<T>,
  thrown: unknown,
): Error {
  let reason: string;
  if (typeof (thrown as Error | undefined)?.message === "string") {
    reason = (thrown as Error).message;
  } else if (typeof thrown === "object" && thrown !== null) {
    // Its text would be "[object Object]", or fail.
    reason = "it threw an object that is not an Error, see the cause";
  } else {
    reason = String(thrown);
  }
  // The compiler's ES2021 types do not know the second argument.
  const ErrorWithCause = Error as new (
    message: string,
    options: { cause: unknown },
  ) => Error;
  return new ErrorWithCause(POST_CONSTRUCT_ERROR(constr.name, reason), {
    cause: thrown,
  });
}

function _postConstruct<T>(
  constr: interfaces.Newable<T>,
  instance: T,
): void | Promise<void> {
  if (Reflect.hasMetadata(METADATA_KEY.POST_CONSTRUCT, constr)) {
    const data: Metadata = Reflect.getMetadata(
      METADATA_KEY.POST_CONSTRUCT,
      constr,
    );
    try {
      return (instance as interfaces.Instance<T>)[data.value as string]?.();
    } catch (e) {
      throw _postConstructError(constr, e);
    }
  }
}

function _validateInstanceResolution<T = unknown>(
  binding: interfaces.Binding<T>,
  constr: interfaces.Newable<T>,
): void {
  if (binding.scope !== Scope.Singleton) {
    _throwIfHandlingDeactivation(binding, constr);
  }
}

function _throwIfHandlingDeactivation<T = unknown>(
  binding: interfaces.Binding<T>,
  constr: interfaces.Newable<T>,
): void {
  const scopeErrorMessage = `Class cannot be instantiated in ${
    binding.scope === Scope.Request ? "request" : "transient"
  } scope.`;
  if (typeof binding.onDeactivation === "function") {
    throw new Error(ON_DEACTIVATION_ERROR(constr.name, scopeErrorMessage));
  }

  if (Reflect.hasMetadata(METADATA_KEY.PRE_DESTROY, constr)) {
    throw new Error(PRE_DESTROY_ERROR(constr.name, scopeErrorMessage));
  }
}

function resolveInstance<T>(
  binding: interfaces.Binding<T>,
  constr: interfaces.Newable<T>,
  childRequests: Array<interfaces.Request>,
  resolveRequest: interfaces.ResolveRequestHandler,
): T | Promise<T> {
  _validateInstanceResolution(binding, constr);

  const result = _createInstance(constr, childRequests, resolveRequest);

  if (isPromise(result)) {
    return result.then((resolvedResult) =>
      _getInstanceAfterPostConstruct(constr, resolvedResult),
    );
  } else {
    return _getInstanceAfterPostConstruct(constr, result);
  }
}

export { resolveInstance };
