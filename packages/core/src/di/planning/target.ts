import * as METADATA_KEY from "../constants/metadata_keys.js";
import { interfaces } from "../interfaces/interfaces.js";
import { id } from "../utils/id.js";
import { getSymbolDescription } from "../utils/serialization.js";
import { Metadata } from "./metadata.js";
import { QueryableString } from "./queryable_string.js";

class Target implements interfaces.Target {
  public id: number;
  public type: interfaces.TargetType;
  public serviceIdentifier: interfaces.ServiceIdentifier;
  public name: interfaces.QueryableString;
  public identifier: string | symbol;
  public key!: string | symbol;
  public metadata!: Array<Metadata>;
  /** Position of the constructor parameter this target stands for. */
  public index?: number;
  public undecorated?: interfaces.UndecoratedParameter;

  public constructor(
    type: interfaces.TargetType,
    identifier: string | symbol,
    serviceIdentifier: interfaces.ServiceIdentifier,
    namedOrTagged?: string | Metadata,
  ) {
    this.id = id();
    this.type = type;
    this.serviceIdentifier = serviceIdentifier;
    const queryableName =
      typeof identifier === "symbol"
        ? getSymbolDescription(identifier)
        : identifier;
    this.name = new QueryableString(queryableName || "");
    this.identifier = identifier;
    this.metadata = new Array<Metadata>();

    let metadataItem: interfaces.Metadata | null = null;

    // is named target
    if (typeof namedOrTagged === "string") {
      metadataItem = new Metadata(METADATA_KEY.NAMED_TAG, namedOrTagged);
    } else if (namedOrTagged instanceof Metadata) {
      // is target with metadata
      metadataItem = namedOrTagged;
    }

    // target has metadata
    if (metadataItem !== null) {
      this.metadata.push(metadataItem);
    }
  }

  public hasTag(key: string): boolean {
    for (const m of this.metadata) {
      if (m.key === key) {
        return true;
      }
    }
    return false;
  }

  public isArray(): boolean {
    return this.hasTag(METADATA_KEY.MULTI_INJECT_TAG);
  }

  public matchesArray(name: interfaces.ServiceIdentifier<unknown>): boolean {
    return this.matchesTag(METADATA_KEY.MULTI_INJECT_TAG)(name);
  }

  public isNamed(): boolean {
    return this.hasTag(METADATA_KEY.NAMED_TAG);
  }

  public isTagged(): boolean {
    return this.metadata.some((metadata) =>
      METADATA_KEY.NON_CUSTOM_TAG_KEYS.every((key) => metadata.key !== key),
    );
  }

  public isOptional(): boolean {
    return this.matchesTag(METADATA_KEY.OPTIONAL_TAG)(true);
  }

  public getNamedTag(): interfaces.Metadata<string> | null {
    if (this.isNamed()) {
      return this.metadata.filter(
        (m) => m.key === METADATA_KEY.NAMED_TAG,
      )[0] as interfaces.Metadata<string>;
    }
    return null;
  }

  public getCustomTags(): Array<interfaces.Metadata> | null {
    if (this.isTagged()) {
      return this.metadata.filter((metadata) =>
        METADATA_KEY.NON_CUSTOM_TAG_KEYS.every((key) => metadata.key !== key),
      );
    } else {
      return null;
    }
  }

  public matchesNamedTag(name: string): boolean {
    return this.matchesTag(METADATA_KEY.NAMED_TAG)(name);
  }

  public matchesTag(key: string) {
    return (value: unknown): boolean => {
      for (const m of this.metadata) {
        if (m.key === key && m.value === value) {
          return true;
        }
      }
      return false;
    };
  }
}

export { Target };
