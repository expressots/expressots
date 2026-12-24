import type { devWarning } from "../../diagnostics/dev-warning.js";
import * as ERROR_MSGS from "../constants/error_msgs.js";
import * as METADATA_KEY from "../constants/metadata_keys.js";
import { interfaces } from "../interfaces/interfaces.js";
import { id } from "../utils/id.js";
import {
  getBaseClass,
  getClassName,
  getConstructorOwner,
} from "./class_info.js";
import { describeRequester } from "./describe_request.js";

/*
 * A constructor without parameter decorators inherits those of the class it
 * extends. When that class has @unmanaged() on a parameter, the container
 * reads it as if it were about this constructor, and passes `undefined`.
 *
 * An application can rely on that without knowing, so 4.x goes on passing it
 * and only names the parameter in development. 5.0 will refuse it.
 */

/**
 * `devWarning()`, given by its own module: it uses the Logger, which is a
 * provider, so the container cannot import it.
 */
let warn: typeof devWarning | undefined;

export function setDevWarning(devWarningFunction: typeof devWarning): void {
  warn = devWarningFunction;
}

/** The classes that were looked at, so that container.get() does no more. */
const examined = new WeakSet<NewableFunction>();

function isUnmanaged(marks: Array<interfaces.Metadata> | undefined): boolean {
  return marks?.some((m) => m.key === METADATA_KEY.UNMANAGED_TAG) ?? false;
}

/**
 * Name each parameter that is `undefined` only because a class that `func`
 * extends has `@unmanaged()` on the parameter at that place.
 *
 * @param marks - The parameter decorators read for `func`, its own or not.
 * @param passed - How many arguments the container passes. A parameter
 *   before that gets a value, its own or that of the one after it.
 * @param request - The request that `func` is built for.
 */
export function warnUndecoratedParameters(
  metadataReader: interfaces.MetadataReader,
  func: NewableFunction,
  marks: interfaces.MetadataMap,
  passed: number,
  request: interfaces.Request,
): void {
  if (warn === undefined || examined.has(func)) {
    return;
  }
  examined.add(func);

  // The class that wrote them: up to it, each class reads the same object.
  let marked = func;
  for (
    let base = getBaseClass(func);
    (base as unknown) !== Object &&
    metadataReader.getConstructorMetadata(base).userGeneratedMetadata === marks;
    base = getBaseClass(base)
  ) {
    marked = base;
  }
  const owner = getConstructorOwner(func, marked);
  if (owner === marked || (owner !== func && examined.has(owner))) {
    return;
  }
  examined.add(owner);

  // `length` ends before the first parameter with a default value.
  for (let index = passed; index < owner.length; index++) {
    if (isUnmanaged(marks[index])) {
      warnUndecoratedParameter(warn, owner, marked, index, request);
    }
  }
}

function warnUndecoratedParameter(
  warnOnce: typeof devWarning,
  owner: NewableFunction,
  marked: NewableFunction,
  index: number,
  request: interfaces.Request,
): void {
  const name = getClassName(owner);
  warnOnce(
    "EXP1002",
    () => ({
      summary: `${ERROR_MSGS.MISSING_INJECT_ANNOTATION} argument ${index} in class ${name}. It is undefined, and ExpressoTS 5.0 will refuse it.`,
      details: {
        requestedBy: describeRequester(request.parentRequest, request.target),
        why: `the parameter has no decorator${describeType(owner, index, request.parentContext.container)}. The @unmanaged() in the constructor of ${getClassName(marked)} is meant for that constructor only.`,
        // Not before another parameter, which would take its place.
        fix: `add @inject(<Type or token>) to argument ${index} of the ${name} constructor${
          index === owner.length - 1
            ? ", or @unmanaged() if it has to stay undefined"
            : ""
        }.`,
      },
    }),
    // Two classes can have one name, and each is looked at once.
    `${name}:${index}:${id()}`,
  );
}

// What the compiler emits for an interface, a union or a function type.
const SAY_NOTHING: ReadonlyArray<unknown> = [Object, Function];

/** What the type of the parameter says, for the reason of the warning. */
function describeType(
  owner: NewableFunction,
  index: number,
  container: interfaces.Container,
): string {
  const types: Array<NewableFunction | undefined> =
    Reflect.getOwnMetadata(METADATA_KEY.DESIGN_PARAM_TYPES, owner) || [];
  const type = types[index];
  if (type === undefined || SAY_NOTHING.includes(type)) {
    return ", and its type does not say what to inject";
  }
  const typeName = getClassName(type);
  const canProvide =
    container.isBound(type) ||
    (container.options.autoBindInjectable &&
      Reflect.hasMetadata(METADATA_KEY.PARAM_TYPES, type));
  return canProvide
    ? `. The container could provide its type, ${typeName}, and does not without @inject()`
    : `, and nothing provides its type, ${typeName}`;
}
