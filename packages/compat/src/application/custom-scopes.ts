import { FrameworkError } from "@expressots/core-v5/diagnostics";
import { Scope } from "../di/constants/literal_types.js";
import type { Container } from "../di/inversify.js";
import { refuseWrongConstructors } from "../di/planning/check_constructors.js";
import { listNames } from "../utils/list-names.js";
import { CONTROLLER_KEY } from "./check-run.js";

/**
 * Refuse the start, in every environment, when the application registered a
 * class with a custom scope: it has one instance for the whole application,
 * and its name suggests one for each tenant or user (EXP4013).
 *
 * It also refuses a class whose constructor would get wrong arguments
 * (EXP1002), which the container otherwise finds when it builds the class.
 *
 * It reads the container's bindings, so it covers every way to register:
 * `@provideInScope()`, `@Provider({ scope })`, a module, `ProviderManager` and
 * `inScope()`. Call it once the application has registered everything.
 *
 * @param container - The application's container.
 * @param requestedBy - The application's class.
 * @throws FrameworkError EXP4013, which names every such class and its scope.
 * @internal
 */
export function refuseCustomScopes(
  container: Container,
  requestedBy?: string,
): void {
  refuseWrongConstructors(container);
  const byScope = new Map<string, Set<string>>();
  const builtIn: Array<string> = Object.values(Scope);
  // Optional: a test may stand in for the container.
  const bindings = container["_bindingDictionary"]?.getMap() ?? [];
  for (const [identifier, registered] of bindings) {
    for (const { scope, implementationType } of registered) {
      if (builtIn.includes(scope)) continue;
      // Made anew for each request: its module's scope has no effect on it.
      if (
        implementationType &&
        Reflect.hasMetadata(CONTROLLER_KEY, implementationType)
      ) {
        continue;
      }
      const names = byScope.get(scope) ?? new Set();
      names.add(nameOf(implementationType) ?? nameOf(identifier) ?? "a class");
      byScope.set(scope, names);
    }
  }
  if (byScope.size === 0) return;

  const classes = listNames(
    [...byScope].map(
      ([scope, names]) =>
        `${listNames([...names].sort())} (scope ${JSON.stringify(scope)})`,
    ),
  );
  const one = byScope.size === 1 && [...byScope.values()][0].size === 1;

  throw new FrameworkError(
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
