import * as METADATA_KEY from "../di/constants/metadata_keys.js";
import { LazyServiceIdentifier } from "../di/annotation/lazy_service_identifier.js";
import { Container, type interfaces } from "../di/inversify.js";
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
  type InterceptorMetadata,
} from "./interceptor.interface.js";
import { LoggingInterceptor } from "./interceptors/logging.interceptor.js";
import { PerformanceInterceptor } from "./interceptors/performance.interceptor.js";
import { TimeoutInterceptor } from "./interceptors/timeout.interceptor.js";

/** Priority of an interceptor that has none. */
const DEFAULT_PRIORITY = 100;

const BUILT_IN = new Set<unknown>([
  LoggingInterceptor,
  PerformanceInterceptor,
  TimeoutInterceptor,
]);

/** An interceptor of a route, as far as the start can tell. */
interface Known {
  type: NewableFunction;
  /** The priority it runs with. Unknown when only an instance would tell. */
  runsWith?: number;
  /** The number in its `@Interceptor()`, when nothing reads it. */
  unread?: number;
}

/**
 * Warn, in every environment, of interceptors that a route does not run as
 * their class says: the constructor gets `undefined` for what it asks for, or
 * the priority in `@Interceptor()` is not read. The code is EXP4017, or that
 * of the container's own error where it has the class and cannot create it.
 *
 * It creates none of the application's interceptors, and says only what is
 * certain without that. Call it once the application has registered
 * everything.
 *
 * @param routes - The interceptors of each route, by the route's name.
 * @internal
 */
export function warnOfInterceptors(
  container: interfaces.Container,
  routes: ReadonlyMap<string, ReadonlyArray<unknown>>,
): void {
  // A container without the framework's own bindings has no registry to ask.
  if (routes.size === 0) return;
  if (![Container, Logger].every((one) => container.isBound(one))) return;
  const registry = container.get(InterceptorRegistry);
  const incomplete = new Set<unknown>();

  for (const [route, interceptors] of routes) {
    const members = interceptors.flatMap(membersOf).filter(isInterceptor);

    for (const member of members) {
      if (typeof member !== "function" || registry.created(member)) continue;
      const missing = getsUndefinedFor(member);
      if (missing.length === 0) continue;
      const refusal = container.isBound(member) && refusalOf(container, member);
      if (refusal === undefined) continue;
      incomplete.add(member);
      warnOfMissing(member, missing, route, refusal);
    }

    const known = members.map((member) => describe(registry, member));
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

function describe(registry: InterceptorRegistry, member: Interceptor): Known {
  const type =
    typeof member === "function" ? member : (member.constructor ?? Object);
  const instance =
    typeof member !== "function"
      ? member
      : BUILT_IN.has(member)
        ? registry.get(member)
        : registry.created(member);
  if (!instance && mayHavePriority(type)) return { type };

  const runsWith = instance?.priority ?? DEFAULT_PRIORITY;
  const written = (
    Reflect.getOwnMetadata(INTERCEPTOR_METADATA_KEY.interceptor, type) as
      InterceptorMetadata | undefined
  )?.priority;
  const isRead = instance?.priority !== undefined || written === runsWith;
  return { type, runsWith, unread: isRead ? undefined : written };
}

/**
 * False only when it is certain that instances have no `priority`: neither the
 * class nor one it extends has the word in its source. A decorator is not part
 * of that source.
 */
function mayHavePriority(type: NewableFunction): boolean {
  return classesOf(type).some((one) =>
    /\bpriority\b/.test(Function.prototype.toString.call(one)),
  );
}

/** Whether the number would, or could, give `one` another place on the route. */
function runsElsewhere(one: Known, route: ReadonlyArray<Known>): boolean {
  const at = route.indexOf(one);
  return route.some((other, index) => {
    if (other.type === one.type) return false;
    if (other.runsWith === undefined) return true;
    const isBefore = (mine: number, theirs: number): boolean =>
      mine === theirs ? at < index : mine < theirs;
    return (
      isBefore(one.runsWith!, other.runsWith) !==
      isBefore(one.unread!, other.unread ?? other.runsWith)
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

/**
 * Why the container cannot create a class it has: the registry then creates
 * it without the container, and logs that only as a debug line. It plans the
 * class and creates nothing.
 */
function refusalOf(
  container: interfaces.Container,
  type: NewableFunction,
): FrameworkError | undefined {
  try {
    plan(new MetadataReader(), container, false, "Variable", type);
  } catch (error) {
    if (error instanceof FrameworkError) return error;
  }
  return undefined;
}

function warnOfMissing(
  type: NewableFunction,
  missing: Array<string>,
  route: string,
  refusal: FrameworkError | false,
): void {
  const name = getClassName(type);
  const summary = `${name} gets undefined for ${listNames(missing)} on ${route}.`;
  if (refusal) {
    const [reason] = refusal.message.split("\n");
    startupWarning(
      refusal.code,
      () => ({
        summary,
        details: {
          ...refusal.details,
          why: `the container cannot create ${name}, so it is created without what it asks for. ${reason}`,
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
        why: `the container does not have ${name}, so it is created without what it asks for.`,
        fix,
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
