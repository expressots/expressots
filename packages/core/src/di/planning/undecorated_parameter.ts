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
 * reads it as if it were about this constructor. It leaves the parameter out,
 * so each argument after it arrives one place too far to the left, and the
 * last parameters are `undefined`.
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
 * Name each parameter that is `undefined`, or gets the argument of another
 * one, only because a class that `func` extends has `@unmanaged()`.
 *
 * @param marks - The parameter decorators read for `func`, its own or not.
 * @param passed - The arguments that the container passes, in their order.
 *   The index of each is the place it was meant for.
 * @param request - The request that `func` is built for.
 */
export function warnUndecoratedParameters(
  metadataReader: interfaces.MetadataReader,
  func: NewableFunction,
  marks: interfaces.MetadataMap,
  passed: ReadonlyArray<interfaces.Target>,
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

  const types = getOwnTypes(owner);
  let isLeftOut = false;
  let isNamed = false;
  // `length` ends before the first parameter with a default value, which can
  // still get the argument of another one.
  const count = Math.max(owner.length, passed.length);
  for (let index = 0; index < count; index++) {
    const isUnmanagedHere = isUnmanaged(marks[index]);
    isLeftOut ||= isUnmanagedHere;
    const argument = passed[index];
    const isWrong =
      argument === undefined
        ? isLeftOut
        : isMeantForAnother(argument, index, types);
    // The first decorator of its own ends what the class inherits, so the fix
    // of a parameter that was left out corrects the arguments after it too.
    if (isWrong && (isUnmanagedHere || !isNamed)) {
      isNamed ||= isUnmanagedHere;
      warnUndecoratedParameter(
        warn,
        { owner, marked, marks, types, passed },
        index,
        request,
      );
    }
  }
}

/** The types that the compiler emitted for the constructor of `owner`. */
function getOwnTypes(owner: NewableFunction): ReadonlyArray<unknown> {
  return Reflect.getOwnMetadata(METADATA_KEY.DESIGN_PARAM_TYPES, owner) || [];
}

/**
 * Whether the types say that the argument at `index` belongs elsewhere.
 * A class can pass on what its base class injects, in the order it arrives,
 * and that is no mistake: when the types do not tell, the answer is no.
 */
function isMeantForAnother(
  argument: interfaces.Target,
  index: number,
  types: ReadonlyArray<unknown>,
): boolean {
  if (argument.index === index) {
    return false;
  }
  const type = types[index];
  const wanted = argument.isArray() ? Array : argument.serviceIdentifier;
  if (type === wanted) {
    return false;
  }
  return (
    // It was found by the type of that other parameter.
    types[argument.index as number] === wanted ||
    (typeof wanted === "function" &&
      typeof type === "function" &&
      !SAY_NOTHING.includes(type) &&
      !isSameOrExtends(wanted, type) &&
      !isSameOrExtends(type, wanted))
  );
}

function isSameOrExtends(
  type: NewableFunction,
  base: NewableFunction,
): boolean {
  return type === base || type.prototype instanceof base;
}

/** A class whose parameters are named, and what the container passes to it. */
interface Construction {
  /** The class whose constructor runs. */
  owner: NewableFunction;
  /** The class that has the decorators. */
  marked: NewableFunction;
  marks: interfaces.MetadataMap;
  types: ReadonlyArray<unknown>;
  passed: ReadonlyArray<interfaces.Target>;
}

function warnUndecoratedParameter(
  warnOnce: typeof devWarning,
  construction: Construction,
  index: number,
  request: interfaces.Request,
): void {
  const { owner, marked, marks, types, passed } = construction;
  const name = getClassName(owner);
  const isUndefined = index >= passed.length;
  warnOnce(
    "EXP1002",
    () => ({
      summary: `${ERROR_MSGS.MISSING_INJECT_ANNOTATION} argument ${index} in class ${name}. ${
        isUndefined ? "It is undefined" : describeArrival(construction, index)
      }, and ExpressoTS 5.0 will refuse it.`,
      details: {
        requestedBy: describeRequester(request.parentRequest, request.target),
        why: `the parameter has no decorator${describeType(types[index], request.parentContext.container)}. The @unmanaged() in the constructor of ${getClassName(marked)} is meant for that constructor only.${
          isUndefined && isUnmanaged(marks[index])
            ? ""
            : " The container reads it for this one too: it leaves a parameter out, and the arguments after it move to the left."
        }`,
        // Not before another parameter, which would take its place.
        fix: `add @inject(<Type or token>) to argument ${index} of the ${name} constructor${
          index === owner.length - 1
            ? `, or @unmanaged() if it ${isUndefined ? "has to stay" : "should be"} undefined`
            : ""
        }.`,
      },
    }),
    // Two classes can have one name, and each is looked at once.
    `${name}:${index}:${id()}`,
  );
}

/** Which argument arrives at `index`, and what that leaves undefined. */
function describeArrival(
  { owner, marked, types, passed }: Construction,
  index: number,
): string {
  const { index: place, serviceIdentifier } = passed[index];
  const wanted =
    typeof serviceIdentifier === "function"
      ? getClassName(serviceIdentifier)
      : String(serviceIdentifier);
  const isOwn = types[place as number] === serviceIdentifier;
  const last = owner.length - 1;
  const missing =
    passed.length > last
      ? ""
      : passed.length === last
        ? `, argument ${last} is undefined`
        : `, arguments ${passed.length} to ${last} are undefined`;
  return `It receives ${wanted}, which is meant for argument ${place}${
    isOwn ? "" : ` of ${getClassName(marked)}`
  }${missing}`;
}

// What the compiler emits for an interface, a union or a function type.
const SAY_NOTHING: ReadonlyArray<unknown> = [Object, Function];

/** What the type of the parameter says, for the reason of the warning. */
function describeType(type: unknown, container: interfaces.Container): string {
  if (typeof type !== "function" || SAY_NOTHING.includes(type)) {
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
