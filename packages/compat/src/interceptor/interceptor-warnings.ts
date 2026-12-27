import * as METADATA_KEY from "../di/constants/metadata_keys.js";
import { LazyServiceIdentifier } from "../di/annotation/lazy_service_identifier.js";
import { isCheckRun } from "../application/check-run.js";
import type { interfaces } from "../di/inversify.js";
import {
  getClassName,
  getConstructorOwner,
} from "../di/planning/class_info.js";
import { MetadataReader } from "../di/planning/metadata_reader.js";
import { plan } from "../di/planning/planner.js";
import { getServiceIdentifierAsString } from "../di/utils/serialization.js";
import { startupWarning } from "../diagnostics/dev-warning.js";
import { FrameworkError } from "@expressots/core-v5/diagnostics";
import { Logger } from "../provider/logger/logger.provider.js";
import { listNames } from "../utils/list-names.js";
import { InterceptorRegistry } from "./interceptor-registry.js";
import {
  isComposedInterceptor,
  isConditionalInterceptor,
} from "./interceptor.interface.js";
import { LoggingInterceptor } from "./interceptors/logging.interceptor.js";
import { PerformanceInterceptor } from "./interceptors/performance.interceptor.js";
import { TimeoutInterceptor } from "./interceptors/timeout.interceptor.js";

/** What the registry gives what it asks for. */
const BUILT_IN = new Set<unknown>([
  PerformanceInterceptor,
  TimeoutInterceptor,
  LoggingInterceptor,
]);

/**
 * Stop the start: the container cannot create what runs the interceptors, so
 * the routes would answer without them.
 *
 * @param error - What the container threw.
 * @param route - The first route this happened to.
 * @throws FrameworkError EXP4017, or with the code of the container's error.
 * @internal
 */
export function refuseSkippedInterceptors(
  error: unknown,
  route: string,
): never {
  const refusal = error instanceof FrameworkError ? error : undefined;
  const reason = reasonOf(error);
  // The container's own fix ends in a change to the framework's classes.
  const isSecondLogger =
    refusal?.code === "EXP1013" && reason.endsWith(` ${Logger.name}`);
  throw new FrameworkError(
    `The interceptors of ${route} cannot run, nor those of any other route.`,
    refusal?.code ?? "EXP4017",
    {
      ...refusal?.details,
      requestedBy: route,
      why: `the container cannot create what runs them. ${reason}`,
      fix: isSecondLogger
        ? "bind Logger once: container.rebind(Logger) replaces the framework's, where bind() and @provide() add a second."
        : (refusal?.details.fix ?? "correct this error."),
    },
  );
}

/**
 * Stop the start when a route names something that is no interceptor, so that
 * each of its requests would fail. It creates nothing: what a constructor
 * throws is only known when it runs.
 *
 * @param routes - The interceptors of each route, by the route's name.
 * @throws FrameworkError EXP4017
 * @internal
 */
export function refuseInterceptors(
  routes: ReadonlyMap<string, ReadonlyArray<unknown>>,
): void {
  for (const [route, interceptors] of routes) {
    for (const member of interceptors.flatMap(membersOf)) {
      if (
        isInterceptor(member) &&
        (typeof member === "function" || typeof member.intercept === "function")
      )
        continue;
      const isMissing = member === undefined || member === null;
      const name = isMissing
        ? String(member)
        : typeof member === "function"
          ? `the function ${member.name || "without a name"}`
          : typeof member === "object"
            ? `an object of ${getClassName(member.constructor ?? Object)}`
            : `a ${typeof member}`;
      throw new FrameworkError(
        `${route} names ${name} as an interceptor, and that cannot run.`,
        "EXP4017",
        {
          requestedBy: route,
          why: isMissing
            ? "the import gave no value when the decorator ran, as it does when two files import each other."
            : "an interceptor is a class, or an instance, with an intercept() method.",
          fix: isMissing
            ? "move the interceptor to a file that does not import the controller."
            : "pass a class that implements IInterceptor, or an instance of one, to @UseInterceptors().",
        },
      );
    }
  }
}

/**
 * Warn, in every environment, of interceptors that a route does not run as
 * their class says: the constructor gets `undefined` for what it asks for. The
 * code is EXP4017, or that of the container's own error where it has the class
 * and cannot create it.
 * That error also says why a binding the application made later is not used.
 *
 * It creates nothing and binds nothing, and says only what is certain without
 * that. Call it at the end of the start: `postServerInitialization()` may still
 * bind. A check run does not get that far, and says so. It may throw, from the
 * application's own code: the caller sees to it that the start goes on.
 *
 * @param routes - The interceptors of each route, by the route's name.
 * @param isStarting - Whether the start has not ended, so it may still bind.
 * @internal
 */
export function warnOfInterceptors(
  container: interfaces.Container,
  routes: ReadonlyMap<string, ReadonlyArray<unknown>>,
  isStarting = false,
): void {
  if (routes.size === 0 || !container.isBound(InterceptorRegistry)) return;
  const planned = plannedBinding(container, InterceptorRegistry);
  // Creating the routes has created it. Without it nothing is certain.
  if (planned instanceof FrameworkError || !planned?.cache) return;
  const registry = planned.cache as InterceptorRegistry;
  const note = unseen(isStarting);
  const bindings = new Map<unknown, ReturnType<typeof bindingOf>>();

  for (const [route, interceptors] of routes) {
    for (const interceptor of interceptors) {
      for (const member of membersOf(interceptor).filter(isInterceptor)) {
        // Planned once: most routes share their interceptors.
        if (!bindings.has(member))
          bindings.set(member, bindingOf(container, member));
        const binding = bindings.get(member);

        if (typeof member !== "function") continue;
        if (registry.created(member)) {
          if (binding instanceof FrameworkError && registry.isReplaced(member))
            warnOfUnusedBinding(member, route, binding, true, note);
          continue;
        }
        // The container creates it, or that is not known.
        if (binding !== false && !(binding instanceof FrameworkError)) continue;
        // The registry gives a built-in what it asks for.
        if (binding === false && BUILT_IN.has(member)) continue;
        const missing = getsUndefinedFor(member);
        if (missing.length > 0) {
          warnOfMissing(member, missing, route, binding, note);
        } else if (binding && registry.bindingsForRoutes(member).length > 0) {
          warnOfUnusedBinding(member, route, binding, false, note);
        }
      }
    }
  }
}

function membersOf(interceptor: unknown): Array<unknown> {
  if (isConditionalInterceptor(interceptor)) return [interceptor.interceptor];
  if (isComposedInterceptor(interceptor)) return interceptor.interceptors;
  return [interceptor];
}

type Interceptor = Parameters<InterceptorRegistry["get"]>[0];

/** False for what cannot run, such as `undefined` from a circular import. */
function isInterceptor(member: unknown): member is Interceptor {
  return typeof member === "function"
    ? Boolean(member.prototype)
    : typeof member === "object" && member !== null;
}

type Binding = interfaces.Binding<unknown>;

/**
 * What the container would create a class from: its binding, its error when it
 * cannot, or undefined when that is not known. It creates nothing, and what
 * `autoBindInjectable` binds on the way goes into a child that is dropped.
 */
function plannedBinding(
  container: interfaces.Container,
  type: interfaces.ServiceIdentifier,
): Binding | FrameworkError | undefined {
  try {
    const child = container.createChild();
    const context = plan(new MetadataReader(), child, false, "Variable", type);
    return context.plan.rootRequest.bindings[0];
  } catch (error) {
    return error instanceof FrameworkError ? error : undefined;
  }
}

/** False for what the container does not have. */
const bindingOf = (
  container: interfaces.Container,
  member: Interceptor,
): Binding | FrameworkError | false | undefined =>
  typeof member === "function" &&
  container.isBound(member) &&
  plannedBinding(container, member);

/** The class and those it extends. */
function classesOf(type: NewableFunction): Array<NewableFunction> {
  const classes = [type];
  let base = Object.getPrototypeOf(type.prototype);
  // Up to the last prototype, which is Object's. It is null at once after
  // `extends null`.
  while (base && Object.getPrototypeOf(base)) {
    classes.push(base.constructor);
    base = Object.getPrototypeOf(base);
  }
  return classes;
}

/**
 * What the class asks the container for, and does not get from `new`. A
 * parameter counts with `@inject()`, or with an `@injectable()` class as its
 * type: `options?: { … }` is not for the container.
 */
function getsUndefinedFor(type: NewableFunction): Array<string> {
  const classes = classesOf(type);
  const owner = getConstructorOwner(type, classes[classes.length - 1]);
  const own = (key: string, one: NewableFunction): unknown =>
    Reflect.getOwnMetadata(key, one);

  const tags = (own(METADATA_KEY.TAGGED, owner) ??
    {}) as interfaces.MetadataMap;
  const types = (own(METADATA_KEY.PARAM_TYPES, owner) ??
    own(METADATA_KEY.DESIGN_PARAM_TYPES, owner) ??
    []) as Array<unknown>;
  // `length` leaves out a parameter with a default.
  const asked = Array.from({ length: owner.length }, (_, index) => {
    const declared = types[index];
    return askedFor(tags[index] ?? [], isInjectable(declared) && declared);
  });

  for (const one of classes) {
    const properties = own(METADATA_KEY.TAGGED_PROP, one) ?? {};
    for (const key of Reflect.ownKeys(properties as object)) {
      asked.push(
        askedFor((properties as interfaces.MetadataMap)[key as string]),
      );
    }
  }
  return [...new Set(asked.filter((name) => name !== undefined))];
}

const isInjectable = (type: unknown): type is NewableFunction =>
  typeof type === "function" &&
  Reflect.hasOwnMetadata(METADATA_KEY.PARAM_TYPES, type);

/** The name of what one parameter or property has to get, if anything. */
function askedFor(
  tags: ReadonlyArray<interfaces.Metadata>,
  declared?: NewableFunction | false,
): string | undefined {
  const valueOf = (key: string): unknown =>
    tags.find((tag) => tag.key === key)?.value;
  if (valueOf(METADATA_KEY.OPTIONAL_TAG) || valueOf(METADATA_KEY.UNMANAGED_TAG))
    return undefined;
  const identifier =
    valueOf(METADATA_KEY.INJECT_TAG) ??
    valueOf(METADATA_KEY.MULTI_INJECT_TAG) ??
    declared;
  if (!identifier) return undefined;
  return getServiceIdentifierAsString(
    (identifier instanceof LazyServiceIdentifier
      ? identifier.unwrap()
      : identifier) as interfaces.ServiceIdentifier,
  );
}

/** The first line of an error: for the container's, what it could not do. */
const reasonOf = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).split("\n")[0];

/**
 * Nothing at run time tells `logger?: Logger` from `logger: Logger`, so the
 * fix has a way to say which one it is.
 */
const IF_OPTIONAL = "Where undefined is meant, add @optional() instead.";

/** What is not known yet, for a finding that a later binding ends. */
const unseen = (isStarting: boolean): string =>
  isCheckRun()
    ? " A check does not run postServerInitialization(): if that binds it, ignore this."
    : isStarting
      ? " The start has not ended yet: if postServerInitialization() still binds it, ignore this."
      : "";

/** @param refusal - Of a class the container has and cannot create. */
function warnOfMissing(
  type: NewableFunction,
  missing: Array<string>,
  route: string,
  refusal: FrameworkError | false,
  note: string,
): void {
  const name = getClassName(type);
  const summary = `${name} gets undefined for ${listNames(missing)} on ${route}.`;
  if (refusal) {
    startupWarning(
      refusal.code,
      () => ({
        summary,
        details: {
          ...refusal.details,
          why: `the container cannot create ${name}, so it is created without what it asks for. ${reasonOf(refusal)}${note}`,
          fix: [refusal.details.fix, IF_OPTIONAL].filter(Boolean).join(" "),
        },
      }),
      name,
    );
    return;
  }
  // @provide() would be a second registration beside @injectable() (EXP4009).
  const fix = isInjectable(type)
    ? `pass customInterceptors: [${name}] to setupInterceptorsForExpress() in configureServices().`
    : `add @provide(${name}) to the class.`;
  startupWarning(
    "EXP4017",
    () => ({
      summary,
      details: {
        why: `the container does not have ${name}, so it is created without what it asks for.${note}`,
        fix: `${fix} ${IF_OPTIONAL}`,
      },
    }),
    name,
  );
}

/**
 * Of a class whose binding the container cannot use.
 *
 * @param isCreated - Whether the setup created it, from an earlier binding.
 */
function warnOfUnusedBinding(
  type: NewableFunction,
  route: string,
  refusal: FrameworkError,
  isCreated: boolean,
  note: string,
): void {
  const name = getClassName(type);
  const reason = reasonOf(refusal);
  // And not of something the class asks for.
  const isBoundTwice =
    refusal.code === "EXP1013" && reason.endsWith(` ${name}`);
  startupWarning(
    refusal.code,
    () => ({
      summary: isCreated
        ? `The later binding of ${name} is not used: ${route} runs the earlier one.`
        : `The binding of ${name} is not used: ${route} runs new ${name}().`,
      details: {
        ...refusal.details,
        why: `the container cannot create ${name} from it. ${reason}${note}`,
        fix: isBoundTwice
          ? `keep one binding: container.rebind(${name}) replaces the earlier one, where bind() adds a second.`
          : refusal.details.fix,
      },
    }),
    name,
  );
}
