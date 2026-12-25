import { TargetTypeEnum } from "../constants/literal_types.js";
import { interfaces } from "../interfaces/interfaces.js";
import { getServiceIdentifierAsString } from "../utils/serialization.js";

/**
 * Human-readable name of what a resolution request builds: the
 * implementation class when the binding has one, otherwise the service
 * identifier. Controllers, for example, are bound under a shared symbol,
 * so the class name is the only useful thing to show.
 *
 * @internal
 */
export function describeRequestOwner(request: interfaces.Request): string {
  const implementation = request.bindings[0]?.implementationType as
    { name?: string } | null | undefined;
  if (implementation?.name) {
    return implementation.name;
  }
  return getServiceIdentifierAsString(request.serviceIdentifier);
}

/**
 * Where on its owner a dependency is injected, e.g.
 * `constructor argument 0` or `property "mailer"`.
 *
 * @internal
 */
export function describeInjectionSite(target: interfaces.Target): string {
  if (target.type === TargetTypeEnum.ConstructorArgument) {
    return target.index === undefined
      ? "constructor argument"
      : `constructor argument ${target.index}`;
  }
  if (target.type === TargetTypeEnum.ClassProperty) {
    return `property "${target.name.value()}"`;
  }
  return "direct lookup";
}

/**
 * Who asked for the dependency a target stands for.
 *
 * @param parentRequest - Request of the class being built, or `null`
 *   when the dependency was asked for directly from the container.
 * @param target - The injection target that could not be satisfied.
 * @internal
 */
export function describeRequester(
  parentRequest: interfaces.Request | null,
  target: interfaces.Target,
): string {
  if (parentRequest === null) {
    return "a direct container lookup";
  }
  return `${describeRequestOwner(parentRequest)} (${describeInjectionSite(target)})`;
}

/**
 * The classes that led to a request, outermost first.
 *
 * One class can take more than one resolution step (a controller is
 * looked up by a shared token and then built as itself), so a name that
 * repeats its neighbour is listed once.
 *
 * @internal
 */
export function describeDependencyChain(
  request: interfaces.Request | null,
): Array<string> {
  const chain: Array<string> = [];
  for (
    let current = request;
    current !== null;
    current = current.parentRequest
  ) {
    const owner = describeRequestOwner(current);
    if (chain[0] !== owner) {
      chain.unshift(owner);
    }
  }
  return chain;
}
