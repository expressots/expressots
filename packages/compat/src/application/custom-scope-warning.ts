import { startupWarning } from "../diagnostics/dev-warning.js";
import { Scope } from "../di/constants/literal_types.js";
import type { Container } from "../di/inversify.js";
import { listNames } from "../utils/list-names.js";
import { CONTROLLER_KEY } from "./check-run.js";

/**
 * Warn, in every environment, that what the application registered with a
 * custom scope has one instance for the whole application (EXP4013).
 *
 * It reads the container's bindings, so it covers every way to register:
 * `@provideInScope()`, `@Provider({ scope })`, a module, `ProviderManager` and
 * `inScope()`. Call it once the application has registered everything.
 *
 * @internal
 */
export function warnOfCustomScopes(container: Container): void {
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

  startupWarning(
    "EXP4013",
    () => ({
      summary: `${classes} ${one ? "has one instance" : "have one instance each"}, shared by all requests and all users.`,
      details: {
        why: "a custom scope has one instance for its name, not one for each value such as each tenant.",
        fix: `do not keep a user's or customer's data in ${one ? "it" : "them"}: pass the id in each call. Use @provideSingleton() if one instance for the whole application is meant: that is the same without this warning.`,
      },
    }),
    classes,
  );
}

function nameOf(value: unknown): string | undefined {
  if (typeof value === "function") return value.name || undefined;
  if (typeof value === "symbol") return value.description;
  return typeof value === "string" ? value : undefined;
}
