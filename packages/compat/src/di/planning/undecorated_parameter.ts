import { FrameworkError } from "@expressots/core-v5/diagnostics";
import * as ERROR_MSGS from "../constants/error_msgs.js";
import * as METADATA_KEY from "../constants/metadata_keys.js";
import { interfaces } from "../interfaces/interfaces.js";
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
 * A class's own @unmanaged() in front of a parameter that the container fills
 * does the same. Both are refused, as such a class works with wrong values.
 */

/** The classes that were looked at, so that container.get() does no more. */
const examined = new WeakSet<NewableFunction>();

function isUnmanaged(marks: Array<interfaces.Metadata> | undefined): boolean {
  return marks?.some((m) => m.key === METADATA_KEY.UNMANAGED_TAG) ?? false;
}

/** The errors made here, so that {@link isParameterRefusal} knows them. */
const refusals = new WeakSet<object>();

/** Whether an error is about a parameter that would get a wrong argument. */
export function isParameterRefusal(error: unknown): boolean {
  return typeof error === "object" && error !== null && refusals.has(error);
}

/**
 * Refuse a class with a parameter that is `undefined` only because a class it
 * extends has `@unmanaged()`, or that gets the argument of another one.
 *
 * @param marks - The parameter decorators read for `func`, its own or not.
 * @param passed - The arguments that the container passes, in their order.
 *   The index of each is the place it was meant for.
 * @param request - The request that `func` is built for.
 * @throws `EXP1002`, for the first such parameter.
 */
export function refuseWrongArguments(
  metadataReader: interfaces.MetadataReader,
  func: NewableFunction,
  marks: interfaces.MetadataMap,
  passed: ReadonlyArray<interfaces.Target>,
  request: interfaces.Request,
): void {
  if (examined.has(func)) return;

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
  if (!examined.has(owner)) {
    const types = getOwnTypes(owner);
    const construction = { owner, marked, marks, types, passed };
    const wrong =
      owner === marked
        ? passed.findIndex((argument, index) => argument.index !== index)
        : findWrong(construction);
    if (wrong !== -1) {
      const error =
        owner === marked
          ? shiftedArgumentError(construction, wrong, request)
          : undecoratedParameterError(construction, wrong, request);
      refusals.add(error);
      throw error;
    }
  }
  examined.add(func).add(owner);
}

/** The first parameter without a decorator that gets a wrong argument. */
function findWrong({ owner, marks, types, passed }: Construction): number {
  let isLeftOut = false;
  // `length` ends before the first parameter with a default value, which can
  // still get the argument of another one.
  const count = Math.max(owner.length, passed.length);
  for (let index = 0; index < count; index++) {
    isLeftOut ||= isUnmanaged(marks[index]);
    const argument = passed[index];
    const isWrong =
      argument === undefined
        ? isLeftOut
        : isMeantForAnother(argument, index, types);
    if (isWrong) return index;
  }
  return -1;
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

/** A class that is built, and what the container passes to it. */
interface Construction {
  /** The class whose constructor runs. */
  owner: NewableFunction;
  /** The class that has the decorators. */
  marked: NewableFunction;
  marks: interfaces.MetadataMap;
  types: ReadonlyArray<unknown>;
  passed: ReadonlyArray<interfaces.Target>;
}

/** The error for a class's own `@unmanaged()` before another parameter. */
function shiftedArgumentError(
  construction: Construction,
  index: number,
  request: interfaces.Request,
): FrameworkError {
  const { owner, marks, passed } = construction;
  const name = getClassName(owner);
  const left = Object.keys(marks).filter(
    (place) =>
      isUnmanaged(marks[place]) &&
      Number(place) < Number(passed[passed.length - 1].index),
  );
  return new FrameworkError(
    `The @unmanaged() on argument ${left.join(", ")} of the ${name} constructor moves the arguments after it to the left: argument ${index} would receive ${describeArgument(passed[index])}, which is meant for argument ${passed[index].index}.`,
    "EXP1002",
    {
      requestedBy: describeRequester(request.parentRequest, request.target),
      why: "the container leaves an @unmanaged() parameter out, and passes the others in their order.",
      fix: `move the @unmanaged() parameters of the ${name} constructor behind those the container fills, or let the container give the value with @inject(<token>).`,
    },
  );
}

/** The error for a parameter that only a base class's marks are read for. */
function undecoratedParameterError(
  construction: Construction,
  index: number,
  request: interfaces.Request,
): FrameworkError {
  const { owner, marked, marks, types, passed } = construction;
  const name = getClassName(owner);
  const isUndefined = index >= passed.length;
  return new FrameworkError(
    `${ERROR_MSGS.MISSING_INJECT_ANNOTATION} argument ${index} in class ${name}. ${
      isUndefined
        ? "It would be undefined"
        : describeArrival(construction, index)
    }.`,
    "EXP1002",
    {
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
  );
}

function describeArgument({ serviceIdentifier }: interfaces.Target): string {
  return typeof serviceIdentifier === "function"
    ? getClassName(serviceIdentifier)
    : String(serviceIdentifier);
}

/** Which argument arrives at `index`, and what that leaves undefined. */
function describeArrival(
  { owner, marked, types, passed }: Construction,
  index: number,
): string {
  const { index: place, serviceIdentifier } = passed[index];
  const isOwn = types[place as number] === serviceIdentifier;
  const last = owner.length - 1;
  const missing =
    passed.length > last
      ? ""
      : passed.length === last
        ? `, and argument ${last} would be undefined`
        : `, and arguments ${passed.length} to ${last} would be undefined`;
  return `It would receive ${describeArgument(passed[index])}, which is meant for argument ${place}${
    isOwn ? "" : ` of ${getClassName(marked)}`
  }${missing}`;
}

// What the compiler emits for an interface, a union or a function type.
const SAY_NOTHING: ReadonlyArray<unknown> = [Object, Function];

/** What the type of the parameter says, for the reason of the refusal. */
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
