import { FrameworkError } from "../../diagnostics/framework-error.js";
import { LazyServiceIdentifier } from "../annotation/lazy_service_identifier.js";
import * as ERROR_MSGS from "../constants/error_msgs.js";
import { TargetTypeEnum } from "../constants/literal_types.js";
import * as METADATA_KEY from "../constants/metadata_keys.js";
import { interfaces } from "../interfaces/interfaces.js";
import { getFunctionName } from "../utils/serialization.js";
import { describeRequester } from "./describe_request.js";
import { Metadata } from "./metadata.js";
import { Target } from "./target.js";

// `request` is the request that `func` is built for. Only an error reads it.
function getDependencies(
  metadataReader: interfaces.MetadataReader,
  func: NewableFunction,
  request: interfaces.Request,
): Array<interfaces.Target> {
  const constructorName = getFunctionName(func);
  return getTargets(
    metadataReader,
    constructorName,
    func,
    false,
    request,
    func,
  );
}

function getBaseClass(func: NewableFunction): NewableFunction {
  return Object.getPrototypeOf(func.prototype).constructor;
}

// What the source of a class says about it never changes, and is slow to read.
const constructorInSource = new WeakMap<NewableFunction, boolean>();

/**
 * False only when it is certain that the class has no constructor of its own.
 *
 * A constructor with parameters shows in `length`. `constructor()` does not,
 * and neither do parameters with a default, so the source of the class
 * decides. A class compiled to an ES5 function says nothing: it counts as one
 * that has a constructor.
 */
function mayHaveOwnConstructor(func: NewableFunction): boolean {
  if (func.length > 0) {
    return true;
  }
  let result = constructorInSource.get(func);
  if (result === undefined) {
    const source = Function.prototype.toString.call(func);
    result = !source.startsWith("class") || source.includes("constructor");
    constructorInSource.set(func, result);
  }
  return result;
}

/**
 * The class whose constructor runs with the arguments given to `func`: the
 * first one, from `func` up to `last`, that has a constructor.
 */
function getConstructorOwner(
  func: NewableFunction,
  last: NewableFunction,
): NewableFunction {
  let owner = func;
  while (owner !== last && !mayHaveOwnConstructor(owner)) {
    owner = getBaseClass(owner);
  }
  return owner;
}

// Not getFunctionName: for a class without a name it returns the source code.
function getClassName(func: NewableFunction): string {
  return func.name || "<anonymous>";
}

/**
 * The error for a class without a decorator: `provider` itself, or a class
 * it extends.
 */
function missingInjectableError(
  func: NewableFunction,
  provider: NewableFunction,
  request: interfaces.Request,
): FrameworkError {
  const name = getClassName(func);
  const missing = `${ERROR_MSGS.MISSING_INJECTABLE_ANNOTATION} ${name}.`;
  const requestedBy = describeRequester(request.parentRequest, request.target);

  if (func === provider) {
    return new FrameworkError(missing, "EXP1002", {
      requestedBy,
      why: `${name} is bound in the container, but the class has no decorator, so the container cannot tell what its constructor needs.`,
      // Not @provide(): the class is bound already, and would be bound twice.
      fix: `add @injectable() to the ${name} class.`,
    });
  }

  let child = provider;
  while (getBaseClass(child) !== func) {
    child = getBaseClass(child);
  }
  const providerName = getClassName(provider);
  const childName = getClassName(child);
  // Without @unmanaged(), the container counts these parameters as its own.
  const unmanaged =
    func.length > 0
      ? " and @unmanaged() to each constructor parameter that super() fills"
      : "";

  return new FrameworkError(
    `${providerName} extends ${name}, which the container cannot read. ${missing}`,
    "EXP1002",
    {
      requestedBy,
      why: `the container reads the constructor of every class a provider extends, and ${name} has no decorator. It is the class after "extends" in ${childName}; a library's build can shorten the name.`,
      fix: `if ${name} is your own class, add @injectable() to it${unmanaged}. If it comes from a library, hold it in a field of ${childName} (private readonly inner = new ${name}(...)) instead of extending it.`,
    },
  );
}

// Types that say nothing about what to inject.
const UNINJECTABLE_TYPES: ReadonlyArray<unknown> = [
  undefined,
  Object,
  Function,
  Array,
  String,
  Number,
  Boolean,
];

// A loop, and no closure: this runs for each class of each container.get().
function isUnmanaged(marks: Array<interfaces.Metadata> | undefined): boolean {
  if (marks !== undefined) {
    for (const mark of marks) {
      if (mark.key === METADATA_KEY.UNMANAGED_TAG) {
        return true;
      }
    }
  }
  return false;
}

function hasUnmanaged(
  keys: Array<string>,
  metadata: interfaces.MetadataMap,
): boolean {
  for (const key of keys) {
    if (isUnmanaged(metadata[key])) {
      return true;
    }
  }
  return false;
}

/**
 * What to inject into a constructor that has no parameter decorators, when the
 * class it extends has `@unmanaged()` on its own parameters. That mark is
 * about the arguments of that class's `super()` call. Read as if it were about
 * this constructor, it would leave a parameter `undefined` without an error.
 *
 * An inherited `@inject()` still counts: `constructor(repo) { super(repo) }`
 * may rely on it.
 *
 * @returns `null` when the marks belong to the constructor that runs.
 */
function withoutInheritedUnmanaged(
  metadataReader: interfaces.MetadataReader,
  func: NewableFunction,
  serviceIdentifiers: Array<interfaces.ServiceIdentifier>,
  inherited: interfaces.MetadataMap,
  request: interfaces.Request,
): {
  serviceIdentifiers: Array<interfaces.ServiceIdentifier>;
  metadata: interfaces.MetadataMap;
  length: number;
} | null {
  let marked = func;
  for (
    let base = getBaseClass(func);
    (base as unknown) !== Object &&
    metadataReader.getConstructorMetadata(base).userGeneratedMetadata ===
      inherited;
    base = getBaseClass(base)
  ) {
    marked = base;
  }
  const owner = getConstructorOwner(func, marked);
  if (owner === marked) {
    return null;
  }

  const ownTypes: Array<interfaces.ServiceIdentifier> =
    Reflect.getOwnMetadata(METADATA_KEY.DESIGN_PARAM_TYPES, owner) || [];
  const types = [...serviceIdentifiers];
  const marks = { ...inherited };
  for (let index = 0; index < owner.length; index++) {
    if (!isUnmanaged(marks[index])) {
      continue;
    }
    const type = ownTypes[index] as interfaces.ServiceIdentifier;
    if (UNINJECTABLE_TYPES.includes(type)) {
      const name = getClassName(owner);
      const markedName = getClassName(marked);
      // Not before an injected parameter, which would take its place.
      const orUnmanaged =
        index === owner.length - 1
          ? ", or @unmanaged() if it has to stay undefined"
          : "";
      throw new FrameworkError(
        `${ERROR_MSGS.MISSING_INJECT_ANNOTATION} argument ${index} in class ${name}.`,
        "EXP1002",
        {
          requestedBy: describeRequester(request.parentRequest, request.target),
          why: `the parameter has no decorator, and its type does not say what to inject. The @unmanaged() on argument ${index} of ${markedName} counts for the constructor of ${markedName} only.`,
          fix: `add @inject(<Type or token>) to argument ${index} of the ${name} constructor${orUnmanaged}.`,
        },
      );
    }
    types[index] = type;
    delete marks[index];
  }

  return { serviceIdentifiers: types, metadata: marks, length: owner.length };
}

function getTargets(
  metadataReader: interfaces.MetadataReader,
  constructorName: string,
  func: NewableFunction,
  isBaseClass: boolean,
  request: interfaces.Request,
  provider: NewableFunction,
): Array<interfaces.Target> {
  const metadata = metadataReader.getConstructorMetadata(func);

  // TypeScript compiler generated annotations
  let serviceIdentifiers: Array<interfaces.ServiceIdentifier> | undefined =
    metadata.compilerGeneratedMetadata;

  // All types resolved must be annotated with @injectable
  if (serviceIdentifiers === undefined) {
    throw missingInjectableError(func, provider, request);
  }

  // User generated annotations
  let constructorArgsMetadata = metadata.userGeneratedMetadata;
  let keys = Object.keys(constructorArgsMetadata);
  let length = func.length;

  // A base class is only counted, and counts as it did.
  if (!isBaseClass && hasUnmanaged(keys, constructorArgsMetadata)) {
    const own = withoutInheritedUnmanaged(
      metadataReader,
      func,
      serviceIdentifiers,
      constructorArgsMetadata,
      request,
    );
    if (own !== null) {
      serviceIdentifiers = own.serviceIdentifiers;
      constructorArgsMetadata = own.metadata;
      keys = Object.keys(constructorArgsMetadata);
      length = own.length;
    }
  }

  // A constructor without parameters, or with optional ones, can have more
  // decorated parameters than its length says.
  const iterations = Math.max(keys.length, length);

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
    request,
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

/** The error for a property with @named(), @tagged() or @optional() alone. */
function missingPropertyInjectError(
  metadataReader: interfaces.MetadataReader,
  func: NewableFunction,
  propertyName: string | symbol,
  className: string,
  request: interfaces.Request,
): FrameworkError {
  // A class without decorated properties reads those of the class it extends,
  // so go up to the class that declares this one.
  const metadata = metadataReader.getPropertiesMetadata(func);
  let owner = func;
  let base = getBaseClass(func);
  while (metadataReader.getPropertiesMetadata(base) === metadata) {
    owner = base;
    base = getBaseClass(base);
  }
  const property = String(propertyName);

  return new FrameworkError(
    `${ERROR_MSGS.MISSING_INJECTABLE_ANNOTATION} for property ${property} in class ${className}.`,
    "EXP1002",
    {
      requestedBy: describeRequester(request.parentRequest, request.target),
      why: "the property has a decorator such as @named() or @optional(), but none that says what to inject.",
      fix: `add @inject(<Type or token>) to property ${property} of the ${getClassName(owner)} class.`,
    },
  );
}

function getClassPropsAsTargets(
  metadataReader: interfaces.MetadataReader,
  constructorFunc: NewableFunction,
  constructorName: string,
  request: interfaces.Request,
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
    const serviceIdentifier = metadata.inject || metadata.multiInject;
    if (serviceIdentifier === undefined) {
      throw missingPropertyInjectError(
        metadataReader,
        constructorFunc,
        key,
        constructorName,
        request,
      );
    }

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
      request,
    );

    targets = [...targets, ...baseTargets];
  }

  return targets;
}

function getBaseClassDependencyCount(
  metadataReader: interfaces.MetadataReader,
  func: NewableFunction,
  request: interfaces.Request,
  provider: NewableFunction = func,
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
      request,
      provider,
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
      return getBaseClassDependencyCount(
        metadataReader,
        baseConstructor,
        request,
        provider,
      );
    }
  } else {
    return 0;
  }
}

/**
 * The error for a provider that takes fewer arguments from the container than
 * a class it extends needs.
 */
function tooFewArgumentsError(
  metadataReader: interfaces.MetadataReader,
  provider: NewableFunction,
  request: interfaces.Request,
): FrameworkError {
  // The class that getBaseClassDependencyCount() stopped at.
  let base = provider;
  let targets: Array<interfaces.Target>;
  do {
    base = getBaseClass(base);
    targets = getTargets(
      metadataReader,
      getFunctionName(base),
      base,
      true,
      request,
      provider,
    );
  } while (targets.length === 0);

  const baseName = getClassName(base);
  const indexes = targets
    .filter((target) => target.type === TargetTypeEnum.ConstructorArgument)
    .map((target) => target.index);
  const isOne = indexes.length === 1;
  const args = `argument${isOne ? "" : "s"} ${indexes.join(", ")}`;

  const owner = getConstructorOwner(provider, base);
  const ownerName = getClassName(owner);
  const inheritsConstructor = owner === base;

  return new FrameworkError(
    ERROR_MSGS.ARGUMENTS_LENGTH_MISMATCH(getFunctionName(provider)),
    "EXP1002",
    {
      requestedBy: describeRequester(request.parentRequest, request.target),
      why: inheritsConstructor
        ? `${getClassName(provider)} has no constructor, so it uses the one of ${baseName}, and the container can read its parameters there only when each has a decorator.`
        : `the container expects to fill ${args} of the ${baseName} constructor, and the constructor of ${ownerName} asks it for fewer.`,
      fix: inheritsConstructor
        ? `add @inject(<Type or token>) to ${args} of the ${baseName} constructor.`
        : isOne
          ? `add @unmanaged() to ${args} of the ${baseName} constructor, which ${ownerName} gives to super() itself.`
          : `add @unmanaged() to each parameter of the ${baseName} constructor that ${ownerName} gives to super() itself (${args}).`,
    },
  );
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

export {
  getDependencies,
  getBaseClassDependencyCount,
  getClassName,
  tooFewArgumentsError,
};
