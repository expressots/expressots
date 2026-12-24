import { Metadata } from "../planning/metadata.js";
import {
  createTaggedDecorator,
  InjectionDecorator,
} from "./decorator_utils.js";

// Used to add custom metadata which is used to resolve metadata-based contextual bindings.
function tagged<T>(
  metadataKey: string | number | symbol,
  metadataValue: T | unknown,
): InjectionDecorator {
  return createTaggedDecorator(new Metadata(metadataKey, metadataValue));
}

export { tagged };
