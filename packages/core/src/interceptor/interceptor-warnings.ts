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
import { FrameworkError } from "../diagnostics/framework-error.js";
import { Logger } from "../provider/logger/logger.provider.js";
import { listNames } from "../utils/list-names.js";
import { INTERCEPTOR_METADATA_KEY } from "./interceptor-constants.js";
import { InterceptorRegistry } from "./interceptor-registry.js";
import {
  isComposedInterceptor,
  isConditionalInterceptor,
  type IInterceptor,
  type InterceptorClass,
  type InterceptorMetadata,
} from "./interceptor.interface.js";
import { LoggingInterceptor } from "./interceptors/logging.interceptor.js";
import { PerformanceInterceptor } from "./interceptors/performance.interceptor.js";
import { TimeoutInterceptor } from "./interceptors/timeout.interceptor.js";

/** Priority of an interceptor that has none. */
const DEFAULT_PRIORITY = 100;

/** The priority of the built-ins, to be known without an instance. */
const BUILT_IN = new Map<unknown, number>([
  [PerformanceInterceptor, 1],
  [TimeoutInterceptor, 2],
  [LoggingInterceptor, 5],
]);

/** An interceptor of a route, as far as the start can tell. */
interface Known {
  type: NewableFunction;
  /** The priority it runs with. Unknown when only an instance would tell. */
  runsWith?: number;
  /** The number in its `@Interceptor()`, when nothing reads it. */
  unread?: number;
  /** Whether a condition decides for each request if it runs. */
  isConditional: boolean;
}

/**
 * Warn, in every environment, that the adapter runs the routes without their
 * interceptors, because the container cannot create what runs them.
 *
 * @param error - What the container threw.
 * @param route - The first route this happened to.
 * @internal
 */
export function warnOfSkippedInterceptors(error: unknown, route: string): void {
  const refusal = error instanceof FrameworkError ? error : undefined;
  const reason = reasonOf(error);
  // The container's own fix ends in a change to the framework's classes.
  const isSecondLogger =
    refusal?.code === "EXP1013" && reason.endsWith(` ${Logger.name}`);
  startupWarning(refusal?.code ?? "EXP4017", () => ({
    summary: `The application runs without its interceptors, such as those of ${route}.`,
    details: {
      ...refusal?.details,
      why: `the container cannot create what runs them. ${reason}`,
      fix: isSecondLogger
        ? "bind Logger once: container.rebind(Logger) replaces the framework's, where bind() and @provide() add a second."
        : (refusal?.details.fix ?? "correct this error."),
    },
  }));
}

/**
 * Warn, in every environment, of interceptors that a route does not run as
 * their class says: the constructor gets `undefined` for what it asks for, or
 * the priority in `@Interceptor()` is not read. The code is EXP4017, or that
 * of the container's own error where it has the class and cannot create it.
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
  const incomplete = new Set<unknown>();
  const bindings = new Map<unknown, ReturnType<typeof bindingOf>>();

  for (const [route, interceptors] of routes) {
    const known: Array<Known> = [];

    for (const interceptor of interceptors) {
      const isConditional = isConditionalInterceptor(interceptor);
      for (const member of membersOf(interceptor).filter(isInterceptor)) {
        // Planned once: most routes share their interceptors.
        if (!bindings.has(member))
          bindings.set(member, bindingOf(container, member));
        const binding = bindings.get(member);
        known.push({
          ...describe(container, registry, member, binding),
          isConditional,
        });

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
          incomplete.add(member);
          warnOfMissing(member, missing, route, binding, note);
        } else if (binding && registry.bindingsForRoutes(member).length > 0) {
          warnOfUnusedBinding(member, route, binding, false, note);
        }
      }
    }

    for (const one of known) {
      // The fix for a class outside the container has its number read too.
      if (one.unread === undefined || incomplete.has(one.type)) continue;
      if (runsElsewhere(one, known)) warnOfPriority(one, route);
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

/** @param binding - What `bindingOf()` says of it. */
function describe(
  container: interfaces.Container,
  registry: InterceptorRegistry,
  member: Interceptor,
  binding: Binding | FrameworkError | false | undefined,
): Omit<Known, "isConditional"> {
  const type =
    typeof member === "function" ? member : (member.constructor ?? Object);
  // What the container cannot create, the registry creates with `new`.
  const own = binding && !(binding instanceof FrameworkError) && binding;
  // The registry creates it again, and gives it the number.
  const isReplaced =
    own && typeof member === "function" && registry.isReplaced(member);
  const instance =
    typeof member !== "function"
      ? member
      : (!isReplaced && registry.created(member)) ||
        ((own && own.cache) as IInterceptor | null | undefined | false);
  if (!instance) {
    const isOfType =
      binding !== undefined &&
      (!own ||
        (own.implementationType === type &&
          !own.onActivation &&
          !hasActivation(container, type)));
    if (!isOfType) return { type };
    if (!BUILT_IN.has(type) && mayHavePriority(type)) return { type };
  }

  const written = (
    Reflect.getOwnMetadata(INTERCEPTOR_METADATA_KEY.interceptor, type) as
      InterceptorMetadata | undefined
  )?.priority;
  const priority =
    (instance ? instance.priority : BUILT_IN.get(type)) ??
    (isReplaced ? registry.numberOf(member as InterceptorClass) : undefined);
  const runsWith = priority ?? DEFAULT_PRIORITY;
  const isRead = priority !== undefined || written === runsWith;
  return { type, runsWith, unread: isRead ? undefined : written };
}

/**
 * Whether `container.onActivation()` has a handler for the class, which may
 * set its priority or give another instance.
 */
function hasActivation(
  container: interfaces.Container,
  type: NewableFunction,
): boolean {
  let one: interfaces.Container | null = container;
  while (one) {
    const { _activations } = one as unknown as {
      _activations: interfaces.Lookup<interfaces.BindingActivation>;
    };
    if (_activations.hasKey(type)) return true;
    one = one.parent;
  }
  return false;
}

/**
 * False only when it is certain that instances have no `priority`: neither the
 * class nor one it extends has the word in its source, or a property of that
 * name the container fills. A decorator is not part of that source.
 */
function mayHavePriority(type: NewableFunction): boolean {
  return classesOf(type).some(
    (one) =>
      /\bpriority\b/.test(Function.prototype.toString.call(one)) ||
      "priority" in
        (Reflect.getOwnMetadata(METADATA_KEY.TAGGED_PROP, one) ?? {}),
  );
}

/**
 * Whether the numbers, once read, give `one` another place on the route. False
 * when that is not certain: the priority of the other is not known, or the two
 * may never run for the same request.
 */
function runsElsewhere(one: Known, route: ReadonlyArray<Known>): boolean {
  const at = route.indexOf(one);
  return route.some((other, index) => {
    if (other.type === one.type) return false;
    if (one.isConditional && other.isConditional) return false;
    const theirs = other.runsWith;
    if (theirs === undefined) return false;
    const isBefore = (a: number, b: number): boolean =>
      a === b ? at < index : a < b;
    return (
      isBefore(one.runsWith!, theirs) !==
      isBefore(one.unread!, other.unread ?? theirs)
    );
  });
}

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

function warnOfPriority({ type, unread }: Known, route: string): void {
  const name = getClassName(type);
  startupWarning(
    "EXP4017",
    () => ({
      summary: `The priority ${unread} in @Interceptor() of ${name} is not read, so it runs with ${DEFAULT_PRIORITY} on ${route}.`,
      details: {
        why: "that number counts only when the route names the class, and the container has it when setupInterceptorsForExpress() runs with autoDiscover.",
        fix: `write priority = ${unread}; as a field of ${name}: that always counts, and changes the order. Remove the number from @Interceptor() if today's order is meant.`,
      },
    }),
    name,
  );
}
