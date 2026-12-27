import { BindingTypeEnum } from "../constants/literal_types.js";
import * as METADATA_KEY from "../constants/metadata_keys.js";
import type { Container } from "../inversify.js";
import { createMockRequest } from "./planner.js";
import { getDependencies } from "./reflection_utils.js";
import { isParameterRefusal } from "./undecorated_parameter.js";

/**
 * Refuse each class that the container builds and whose constructor would get wrong arguments
 * (EXP1002), without building one. The other errors of a constructor stay
 * for the moment its class is built: an application may never ask for it.
 * A class bound with `toConstructor()` is handed over, and the application
 * gives it every argument, so it is not looked at.
 */
export function refuseWrongConstructors(container: Container): void {
  // Optional: a test may stand in for the container.
  const bindings = container["_bindingDictionary"]?.getMap() ?? [];
  for (const [identifier, registered] of bindings) {
    for (const { type, implementationType } of registered) {
      // The refused ones all have a parameter decorator, their own or not.
      if (
        type !== BindingTypeEnum.Instance ||
        !implementationType ||
        !Reflect.hasMetadata(METADATA_KEY.TAGGED, implementationType)
      ) {
        continue;
      }
      try {
        getDependencies(
          container["_metadataReader"],
          implementationType as NewableFunction,
          createMockRequest(container, identifier, "", ""),
        );
      } catch (error) {
        if (isParameterRefusal(error)) throw error;
      }
    }
  }
}
