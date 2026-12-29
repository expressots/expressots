import type { Container, ContainerModule } from "../di/inversify.js";
import type { interfaces } from "../di/interfaces/interfaces.js";
import { refuseWrongConstructors } from "../di/planning/check_constructors.js";
import { customScopeError, isRefused } from "../di/scope/custom-scope.js";

/**
 * Refuse the start, in every environment, when the application registered a
 * class with a custom scope: it would have one instance for the whole
 * application, and its name suggests one for each tenant or user (EXP4013).
 *
 * It also refuses a class whose constructor would get wrong arguments
 * (EXP1002), which the container otherwise finds when it builds the class.
 *
 * It reads the bindings of the application's container, to name every class at
 * once: those of `@provideInScope()`, `@Provider({ scope })`, a module,
 * `ProviderManager` and `inScope()`. Call it once the application has
 * registered everything. From then on `inScope()` on this container, and on a
 * child made from it, is refused at that call.
 *
 * It does not see another container, nor a scope set later through a binding
 * syntax that was kept. A container refuses those itself, when it is asked for
 * an instance: see `tryGetFromScope()`.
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
  checkBindings(container, requestedBy);
  container["_started"] = true;
}

/**
 * Load a module that `checkBindings()` checks next: it names every class at
 * once, so `inScope()` is not refused while the module loads.
 *
 * @internal
 */
export function loadModule(
  container: Container,
  module: ContainerModule,
): void {
  const started = container["_started"];
  container["_started"] = false;
  try {
    container.load(module);
  } finally {
    container["_started"] = started;
  }
}

/**
 * What `refuseCustomScopes()` refuses, without its effect on a later
 * `inScope()`: a lazy module can load before the application has started.
 *
 * @param requestedBy - The application's class, or the module's name.
 * @throws FrameworkError EXP4013 or EXP1002.
 * @internal
 */
export function checkBindings(
  container: Container,
  requestedBy?: string,
): void {
  refuseWrongConstructors(container);
  const refused: Array<interfaces.Binding<unknown>> = [];
  // Optional: a test may stand in for the container.
  container["_bindingDictionary"]?.traverse((_identifier, bindings) => {
    refused.push(...bindings.filter(isRefused));
  });
  if (refused.length > 0) throw customScopeError(refused, requestedBy);
}
