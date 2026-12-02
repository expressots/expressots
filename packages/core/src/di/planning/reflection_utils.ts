import { FrameworkError } from "../../diagnostics/framework-error.js";
import { LazyServiceIdentifier } from "../annotation/lazy_service_identifier.js";
import * as ERROR_MSGS from "../constants/error_msgs.js";
import { TargetTypeEnum } from "../constants/literal_types.js";
import * as METADATA_KEY from "../constants/metadata_keys.js";
import { interfaces } from "../interfaces/interfaces.js";
import { getFunctionName } from "../utils/serialization.js";
import { Metadata } from "./metadata.js";
import { Target } from "./target.js";

function getDependencies(
  metadataReader: interfaces.MetadataReader,
  func: NewableFunction,
): Array<interfaces.Target> {
  const constructorName = getFunctionName(func);
  return getTargets(metadataReader, constructorName, func, false);
}

function getTargets(
  metadataReader: interfaces.MetadataReader,
  constructorName: string,
  func: NewableFunction,
  isBaseClass: boolean,
): Array<interfaces.Target> {
  const metadata = metadataReader.getConstructorMetadata(func);

  // TypeScript compiler generated annotations
  const serviceIdentifiers = metadata.compilerGeneratedMetadata;

  // All types resolved must be annotated with @injectable
  if (serviceIdentifiers === undefined) {
    const msg = `${ERROR_MSGS.MISSING_INJECTABLE_ANNOTATION} ${constructorName}.`;
    throw new Error(msg);
  }

  // User generated annotations
  const constructorArgsMetadata = metadata.userGeneratedMetadata;

  const keys = Object.keys(constructorArgsMetadata);
  const hasUserDeclaredUnknownInjections = func.length === 0 && keys.length > 0;
  const hasOptionalParameters = keys.length > func.length;

  const iterations =
    hasUserDeclaredUnknownInjections || hasOptionalParameters
      ? keys.length
      : func.length;

  // Target instances that represent constructor arguments to be injected
  const constructorTargets = getConstructorArgsAsTargets(
    isBaseClass,
    constructorName,
    serviceIdentifiers,
    constructorArgsMetadata,
    iterations,
  );

  // Target instances that represent properties to be injected
  const propertyTargets = getClassPropsAsTargets(
    metadataReader,
    func,
    constructorName,
  );

  const targets = [...constructorTargets, ...propertyTargets];

  return targets;
}
function getConstructorArgsAsTarget(
  index: number,
  isBaseClass: boolean,
  constructorName: string,
  serviceIdentifiers: Array<interfaces.ServiceIdentifier>,
  constructorArgsMetadata: interfaces.MetadataMap,
): Target | null {
  // Create map from array of metadata for faster access to metadata
  const targetMetadata = constructorArgsMetadata[index.toString()] || [];
  const metadata = formatTargetMetadata(targetMetadata);
  const isManaged = metadata.unmanaged !== true;

  // Take types to be injected from user-generated metadata
  // if not available use compiler-generated metadata
  let serviceIdentifier: interfaces.ServiceIdentifier<unknown> | undefined =
    serviceIdentifiers[index];
  const injectIdentifier = metadata.inject || metadata.multiInject;
  serviceIdentifier = (
    injectIdentifier ? injectIdentifier : serviceIdentifier
  ) as interfaces.ServiceIdentifier<unknown> | undefined;

  // we unwrap LazyServiceIdentifier wrappers to allow circular dependencies on symbols
  if (serviceIdentifier instanceof LazyServiceIdentifier) {
    serviceIdentifier = serviceIdentifier.unwrap();
  }

  // Types Object and Function are too ambiguous to be resolved
  // user needs to generate metadata manually for those
  if (isManaged) {
    const isObject = serviceIdentifier === Object;
    const isFunction = serviceIdentifier === Function;
    const isUndefined = serviceIdentifier === undefined;
    const isUnknownType = isObject || isFunction || isUndefined;

    if (!isBaseClass && isUnknownType) {
      throw new FrameworkError(
        `${ERROR_MSGS.MISSING_INJECT_ANNOTATION} argument ${index} in class ${constructorName}.`,
        "EXP1002",
        {
          // No type at all means the build emitted no decorator metadata.
          // `Object` or `Function` means it did, but the declared type
          // (an interface, a union, `any`) has no runtime value to match.
          why: isUndefined
            ? "the parameter's type is not available at runtime. This build does not emit decorator metadata: tsc does when emitDecoratorMetadata is on, while tsx and esbuild do not, so the same code can work in one and fail in the other."
            : "the parameter's type has no runtime value to look up. An interface, a union or `any` is erased by the compiler.",
          fix: `add @inject(<Type or token>) to argument ${index} of the ${constructorName} constructor.`,
        },
      );
    }

    const target = new Target(
      TargetTypeEnum.ConstructorArgument,
      metadata.targetName as string | symbol,
      serviceIdentifier as interfaces.ServiceIdentifier,
    );
    target.metadata = targetMetadata;
    target.index = index;
    return target;
  }

  return null;
}

function getConstructorArgsAsTargets(
  isBaseClass: boolean,
  constructorName: string,
  serviceIdentifiers: Array<interfaces.ServiceIdentifier>,
  constructorArgsMetadata: interfaces.MetadataMap,
  iterations: number,
): Array<interfaces.Target> {
  const targets: Array<interfaces.Target> = [];
  for (let i = 0; i < iterations; i++) {
    const index = i;
    const target = getConstructorArgsAsTarget(
      index,
      isBaseClass,
      constructorName,
      serviceIdentifiers,
      constructorArgsMetadata,
    );
    if (target !== null) {
      targets.push(target);
    }
  }

  return targets;
}

function _getServiceIdentifierForProperty(
  inject: string | symbol | unknown,
  multiInject: object | unknown,
  propertyName: string | symbol,
  className: string,
): unknown {
  const serviceIdentifier = inject || multiInject;
  if (serviceIdentifier === undefined) {
    const msg = `${ERROR_MSGS.MISSING_INJECTABLE_ANNOTATION} for property ${String(propertyName)} in class ${className}.`;
    throw new Error(msg);
  }
  return serviceIdentifier;
}

function getClassPropsAsTargets(
  metadataReader: interfaces.MetadataReader,
  constructorFunc: NewableFunction,
  constructorName: string,
): Array<interfaces.Target> {
  const classPropsMetadata =
    metadataReader.getPropertiesMetadata(constructorFunc);
  let targets: Array<interfaces.Target> = [];
  const symbolKeys = Object.getOwnPropertySymbols(classPropsMetadata);
  const stringKeys: Array<string | symbol> = Object.keys(classPropsMetadata);
  const keys: Array<string | symbol> = stringKeys.concat(symbolKeys);

  for (const key of keys) {
    // the metadata for the property being injected
    const targetMetadata = classPropsMetadata[
      key
    ] as Array<interfaces.Metadata>;

    // the metadata formatted for easier access
    const metadata = formatTargetMetadata(targetMetadata);

    const identifier = metadata.targetName || key;

    // Take types to be injected from user-generated metadata
    const serviceIdentifier = _getServiceIdentifierForProperty(
      metadata.inject,
      metadata.multiInject,
      key,
      constructorName,
    );

    // The property target
    const target = new Target(
      TargetTypeEnum.ClassProperty,
      identifier as string | symbol,
      serviceIdentifier as interfaces.ServiceIdentifier<unknown>,
    );
    target.metadata = targetMetadata;
    targets.push(target);
  }

  // Check if base class has injected properties
  const baseConstructor = Object.getPrototypeOf(
    constructorFunc.prototype,
  ).constructor;

  if (baseConstructor !== Object) {
    const baseTargets = getClassPropsAsTargets(
      metadataReader,
      baseConstructor,
      constructorName,
    );

    targets = [...targets, ...baseTargets];
  }

  return targets;
}

function getBaseClassDependencyCount(
  metadataReader: interfaces.MetadataReader,
  func: NewableFunction,
): number {
  const baseConstructor = Object.getPrototypeOf(func.prototype).constructor;

  if (baseConstructor !== Object) {
    // get targets for base class
    const baseConstructorName = getFunctionName(baseConstructor);

    const targets = getTargets(
      metadataReader,
      baseConstructorName,
      baseConstructor,
      true,
    );

    // get unmanaged metadata
    const metadata = targets.map((t) =>
      t.metadata.filter((m) => m.key === METADATA_KEY.UNMANAGED_TAG),
    );

    // Compare the number of constructor arguments with the number of
    // unmanaged dependencies unmanaged dependencies are not required
    const unmanagedCount = ([] as Array<Metadata>).concat.apply(
      [],
      metadata,
    ).length;
    const dependencyCount = targets.length - unmanagedCount;

    if (dependencyCount > 0) {
      return dependencyCount;
    } else {
      return getBaseClassDependencyCount(metadataReader, baseConstructor);
    }
  } else {
    return 0;
  }
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function formatTargetMetadata(targetMetadata: Array<interfaces.Metadata>) {
  // Create map from array of metadata for faster access to metadata
  const targetMetadataMap: Record<string, unknown> = {};
  targetMetadata.forEach((m: interfaces.Metadata) => {
    targetMetadataMap[m.key.toString()] = m.value;
  });

  // user generated metadata
  return {
    inject: targetMetadataMap[METADATA_KEY.INJECT_TAG],
    multiInject: targetMetadataMap[METADATA_KEY.MULTI_INJECT_TAG],
    targetName: targetMetadataMap[METADATA_KEY.NAME_TAG],
    unmanaged: targetMetadataMap[METADATA_KEY.UNMANAGED_TAG],
  };
}

export { getDependencies, getBaseClassDependencyCount, getFunctionName };
