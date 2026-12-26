import * as METADATA_KEY from "../constants/metadata_keys.js";
import { Metadata } from "../planning/metadata.js";
import {
  createTaggedDecorator,
  InjectionDecorator,
} from "./decorator_utils.js";

function optional(): InjectionDecorator {
  return createTaggedDecorator(new Metadata(METADATA_KEY.OPTIONAL_TAG, true));
}

export { optional };
