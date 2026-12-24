import type { devWarning } from "../../diagnostics/dev-warning.js";
import * as ERROR_MSGS from "../constants/error_msgs.js";
import { TargetTypeEnum } from "../constants/literal_types.js";
import * as METADATA_KEY from "../constants/metadata_keys.js";
import { interfaces } from "../interfaces/interfaces.js";
import { id } from "../utils/id.js";
import {
  getBaseClass,
  getClassName,
  getConstructorOwner,
} from "./class_info.js";
import { describeRequester } from "./describe_request.js";
import { Metadata } from "./metadata.js";
import { Target } from "./target.js";

/*
 * A constructor without parameter decorators inherits those of the class it
 * extends. When that class has @unmanaged() on a parameter, the container
 * read it as if it were about this constructor, and passed `undefined`.
 *
 * Now such a parameter is injected when its type names something the
 * container can build. When not, it stays `undefined`, because an application
 * that starts must go on starting in 4.x, and a development warning names it.
 */

/** The service identifier of a parameter whose type says nothing. */
const NOTHING = Symbol("a parameter without a type");

function saysNothing(type: unknown): boolean {
  return type === undefined || type === Object || type === Function;
}

// A loop, and no closure: this runs for each class of each container.get().
function isUnmanaged(marks: Array<interfaces.Metadata> | undefined): boolean {
  if (marks !== undefined) {
    for (const mark of marks) {
      if (mark.key === METADATA_KEY.UNMANAGED_TAG) {
        return true;
      }
    }
  }
  return false;
}

export function hasUnmanaged(
  keys: Array<string>,
  metadata: interfaces.MetadataMap,
): boolean {
  for (const key of keys) {
    if (isUnmanaged(metadata[key])) {
      return true;
    }
  }
  return false;
}

/** Whether a value of one type can be meant where the other is declared. */
function areRelated(a: unknown, b: unknown): boolean {
  return (
    a === b ||
    saysNothing(a) ||
    saysNothing(b) ||
    (a as NewableFunction).prototype instanceof (b as NewableFunction) ||
    (b as NewableFunction).prototype instanceof (a as NewableFunction)
  );
}

function getOwnTypes(func: NewableFunction): Array<unknown> {
  return Reflect.getOwnMetadata(METADATA_KEY.DESIGN_PARAM_TYPES, func) || [];
}

/**
 * Give a target to each parameter that was `undefined`.
 *
 * `passed` has the arguments as the container passed them until 4.6.0. They
 * leave out the parameters with `@unmanaged()`, so they can be one place too
 * far to the left, and a class can rely on it: `constructor(x) { super(5, x) }`
 * under a base class with `(@unmanaged() size, @inject(X) x)`. An argument
 * that is passed therefore stays, unless the parameter's own type names
 * something else that is bound.
 */
export function withUndecoratedParameters(
  metadataReader: interfaces.MetadataReader,
  func: NewableFunction,
  inherited: interfaces.MetadataMap,
  passed: Array<interfaces.Target>,
): Array<interfaces.Target> {
  let marked = func;
  for (
    let base = getBaseClass(func);
    (base as unknown) !== Object &&
    metadataReader.getConstructorMetadata(base).userGeneratedMetadata ===
      inherited;
    base = getBaseClass(base)
  ) {
    marked = base;
  }
  const owner = getConstructorOwner(func, marked);
  if (owner === marked) {
    return passed;
  }

  const ownTypes = getOwnTypes(owner);
  const markedTypes = getOwnTypes(marked);
  // An inherited @inject() is about a parameter of the class that has it.
  const typeOf = (target: interfaces.Target): unknown => {
    const from = target.index as number;
    return (inherited[from] ? markedTypes : ownTypes)[from];
  };

  const targets: Array<interfaces.Target> = [];
  for (let index = 0; index < owner.length; index++) {
    const type = ownTypes[index];
    const now = passed[index];
    if (now !== undefined && areRelated(type, typeOf(now))) {
      targets.push(now);
      continue;
    }
    const own = passed.find((target) => target.index === index);
    if (
      own !== undefined &&
      (saysNothing(type) ||
        (!saysNothing(typeOf(own)) && areRelated(type, typeOf(own))))
    ) {
      targets.push(own);
      continue;
    }

    const target = new Target(
      TargetTypeEnum.ConstructorArgument,
      undefined as unknown as string,
      (saysNothing(type) ? NOTHING : type) as interfaces.ServiceIdentifier,
      new Metadata(METADATA_KEY.OPTIONAL_TAG, true),
    );
    target.index = index;
    target.undecorated = { owner, marked, instead: now };
    targets.push(target);
  }
  return targets.concat(passed.slice(targets.length));
}

/**
 * `devWarning()`, given by its own module: it uses the Logger, which is a
 * provider, so the container cannot import it.
 */
let warn: typeof devWarning | undefined;

export function setDevWarning(devWarningFunction: typeof devWarning): void {
  warn = devWarningFunction;
}

/** The parameters that were named, so that each request does no more. */
const named = new WeakMap<NewableFunction, Set<number>>();

/**
 * Name a parameter that stays `undefined`, once.
 *
 * @param request - The request of the parameter.
 * @param reason - Why the container could not build its type, if it is bound.
 */
export function warnUndecoratedParameter(
  request: interfaces.Request,
  reason?: unknown,
): void {
  const { target } = request;
  const { owner, marked } =
    target.undecorated as interfaces.UndecoratedParameter;
  const index = target.index as number;
  let indexes = named.get(owner);
  if (warn === undefined || indexes?.has(index)) {
    return;
  }
  if (indexes === undefined) {
    named.set(owner, (indexes = new Set()));
  }
  indexes.add(index);

  const name = getClassName(owner);
  const markedName = getClassName(marked);
  warn(
    "EXP1002",
    () => {
      let type = "its type does not say what to inject";
      if (reason !== undefined) {
        const text = reason instanceof Error ? reason.message : String(reason);
        type = `the container cannot build its type, ${getClassName(target.serviceIdentifier as NewableFunction)}: ${text.split("\n")[0]}`;
      } else if (target.serviceIdentifier !== NOTHING) {
        type = `nothing provides its type, ${getClassName(target.serviceIdentifier as NewableFunction)}`;
      }
      // One of many has a request for the array between it and who asked.
      let built = request.parentRequest as interfaces.Request;
      if (built.parentRequest?.target === built.target) {
        built = built.parentRequest;
      }
      // Not before another parameter, which would take its place.
      const orUnmanaged =
        index === owner.length - 1
          ? ", or @unmanaged() if it has to stay undefined"
          : "";
      return {
        summary: `${ERROR_MSGS.MISSING_INJECT_ANNOTATION} argument ${index} in class ${name}. It is undefined, and ExpressoTS 5.0 will refuse it.`,
        details: {
          requestedBy: describeRequester(built.parentRequest, built.target),
          why: `the parameter has no decorator, and ${type}. The @unmanaged() in the constructor of ${markedName} counts for that constructor only.`,
          fix: `add @inject(<Type or token>) to argument ${index} of the ${name} constructor${orUnmanaged}.`,
        },
      };
    },
    // Two classes can have one name.
    `${name}:${index}:${id()}`,
  );
}
