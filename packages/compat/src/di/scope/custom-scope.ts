import { FrameworkError } from "@expressots/core-v5/diagnostics";
import { listNames } from "../../utils/list-names.js";
import { Scope } from "../constants/literal_types.js";
import type { interfaces } from "../interfaces/interfaces.js";

/** Where the decorators of adapter-express keep the routes of a controller. */
export const CONTROLLER_KEY = "inversify-express-utils:controller";

/** What a refusal names: a binding, or the scope it was about to get. */
export type CustomScoped = Pick<
  interfaces.Binding,
  "scope" | "implementationType" | "serviceIdentifier"
>;

const BUILT_IN: ReadonlyArray<string> = Object.values(Scope);

/**
 * Whether a binding has a custom scope and is refused for it. A controller is
 * not: requests do not use the binding of its module, so its scope has no
 * effect on them. What does resolve that binding is refused then.
 *
 * Own metadata only: a service that extends a controller is a service.
 *
 * @internal
 */
export function isRefused({
  scope,
  implementationType,
}: CustomScoped): boolean {
  return (
    !BUILT_IN.includes(scope) &&
    !(
      typeof implementationType === "function" &&
      Reflect.hasOwnMetadata(CONTROLLER_KEY, implementationType)
    )
  );
}

/**
 * The refusal of custom scopes (EXP4013), in the same words wherever it is
 * found: at the start for all classes at once, at an `inScope()` after it, or
 * when a container is asked for an instance.
 *
 * @param refused - The bindings to name.
 * @param requestedBy - Who asked, where that is known.
 * @internal
 */
export function customScopeError(
  refused: ReadonlyArray<CustomScoped>,
  requestedBy?: string,
): FrameworkError {
  const byScope = new Map<string, Set<string>>();
  for (const { scope, implementationType, serviceIdentifier } of refused) {
    const names = byScope.get(scope) ?? new Set();
    names.add(
      nameOf(implementationType) ?? nameOf(serviceIdentifier) ?? "a class",
    );
    byScope.set(scope, names);
  }
  const classes = listNames(
    [...byScope].map(
      ([scope, names]) =>
        `${listNames([...names].sort())} (scope ${JSON.stringify(scope)})`,
    ),
  );
  const one = byScope.size === 1 && [...byScope.values()][0].size === 1;

  return new FrameworkError(
    `${classes} ${one ? "has one instance" : "have one instance each"}, shared by all requests and all users.`,
    "EXP4013",
    {
      requestedBy,
      why: "a custom scope has one instance for its name, not one for each value such as each tenant.",
      fix: `register ${one ? "it" : "each"} with @provideSingleton(), or bind(X).to(X).inSingletonScope(), and pass the tenant's or user's id in each call. Keep no user's or customer's data in a field.`,
    },
  );
}

function nameOf(value: unknown): string | undefined {
  if (typeof value === "function") return value.name || undefined;
  if (typeof value === "symbol") return value.description;
  return typeof value === "string" ? value : undefined;
}
