import { Binding } from "../bindings/binding.js";
import * as ERROR_MSGS from "../constants/error_msgs.js";
import { Scope, TargetTypeEnum } from "../constants/literal_types.js";
import * as METADATA_KEY from "../constants/metadata_keys.js";
import { interfaces } from "../interfaces/interfaces.js";
import { MetadataReader } from "../planning/metadata_reader.js";
import {
  createMockRequest,
  getBindingDictionary,
  plan,
} from "../planning/planner.js";
import { resolve } from "../resolution/resolver.js";
import { BindingToSyntax } from "../syntax/binding_to_syntax.js";
import { isPromise, isPromiseOrContainsPromise } from "../utils/async.js";
import { id } from "../utils/id.js";
import {
  LATE_CREATION,
  LATE_REMOVAL,
  LATE_SYNC_CREATION,
  LATE_SYNC_REMOVAL,
  logLateErrors,
  startEach,
  waitForEach,
} from "../utils/late_error.js";
import { getServiceIdentifierAsString } from "../utils/serialization.js";
import { ContainerSnapshot } from "./container_snapshot.js";
import { Lookup } from "./lookup.js";
import { ModuleActivationStore } from "./module_activation_store.js";

type GetArgs<T> = Omit<
  interfaces.NextArgs<T>,
  "contextInterceptor" | "targetType"
>;

/**
 * The dependency injection container used by ExpressoTS. Holds service
 * bindings, resolves them with scope handling (singleton, transient,
 * request), and supports hierarchical containers, container modules,
 * snapshots, and activation/deactivation hooks. It refuses to resolve a
 * binding with a custom scope (EXP4013).
 *
 * Application code rarely instantiates this directly; the framework
 * creates the container during bootstrap and exposes it through
 * `AppContainer` and module registration.
 *
 * @public API
 */
class Container implements interfaces.Container {
  public id: number;
  public parent: interfaces.Container | null;
  public readonly options: interfaces.ContainerOptions;
  private _middleware: interfaces.Next | null;
  private _bindingDictionary: interfaces.Lookup<interfaces.Binding<unknown>>;
  private _activations: interfaces.Lookup<
    interfaces.BindingActivation<unknown>
  >;
  private _deactivations: interfaces.Lookup<
    interfaces.BindingDeactivation<unknown>
  >;
  private _snapshots: Array<interfaces.ContainerSnapshot>;
  private _metadataReader: interfaces.MetadataReader;
  private _moduleActivationStore: interfaces.ModuleActivationStore;
  /** Set by `refuseCustomScopes()`: `inScope()` is refused from then on. */
  private _started: boolean;

  public static merge(
    container1: interfaces.Container,
    container2: interfaces.Container,
    ...containers: Array<interfaces.Container>
  ): interfaces.Container {
    const container = new Container();
    const targetContainers: Array<
      interfaces.Lookup<interfaces.Binding<unknown>>
    > = [container1, container2, ...containers].map((targetContainer) =>
      getBindingDictionary(targetContainer),
    );
    const bindingDictionary: interfaces.Lookup<interfaces.Binding<unknown>> =
      getBindingDictionary(container);

    function copyDictionary(
      origin: interfaces.Lookup<interfaces.Binding<unknown>>,
      destination: interfaces.Lookup<interfaces.Binding<unknown>>,
    ): void {
      origin.traverse((_key, value) => {
        value.forEach((binding) => {
          destination.add(binding.serviceIdentifier, binding.clone());
        });
      });
    }

    targetContainers.forEach((targetBindingDictionary) => {
      copyDictionary(targetBindingDictionary, bindingDictionary);
    });

    return container;
  }

  public constructor(containerOptions?: interfaces.ContainerOptions) {
    const options = containerOptions || {};
    if (typeof options !== "object") {
      throw new Error(`${ERROR_MSGS.CONTAINER_OPTIONS_MUST_BE_AN_OBJECT}`);
    }

    if (options.defaultScope === undefined) {
      options.defaultScope = Scope.Transient;
    } else if (
      options.defaultScope !== Scope.Singleton &&
      options.defaultScope !== Scope.Transient &&
      options.defaultScope !== Scope.Request
    ) {
      throw new Error(`${ERROR_MSGS.CONTAINER_OPTIONS_INVALID_DEFAULT_SCOPE}`);
    }

    if (options.autoBindInjectable === undefined) {
      options.autoBindInjectable = false;
    } else if (typeof options.autoBindInjectable !== "boolean") {
      throw new Error(
        `${ERROR_MSGS.CONTAINER_OPTIONS_INVALID_AUTO_BIND_INJECTABLE}`,
      );
    }

    if (options.skipBaseClassChecks === undefined) {
      options.skipBaseClassChecks = false;
    } else if (typeof options.skipBaseClassChecks !== "boolean") {
      throw new Error(
        `${ERROR_MSGS.CONTAINER_OPTIONS_INVALID_SKIP_BASE_CHECK}`,
      );
    }

    this.options = {
      autoBindInjectable: options.autoBindInjectable,
      defaultScope: options.defaultScope,
      skipBaseClassChecks: options.skipBaseClassChecks,
    };

    this.id = id();
    this._bindingDictionary = new Lookup<interfaces.Binding<unknown>>();
    this._snapshots = [];
    this._middleware = null;
    this._activations = new Lookup<interfaces.BindingActivation<unknown>>();
    this._deactivations = new Lookup<interfaces.BindingDeactivation<unknown>>();
    this.parent = null;
    this._metadataReader = new MetadataReader();
    this._moduleActivationStore = new ModuleActivationStore();
    this._started = false;
  }

  public load(...modules: Array<interfaces.ContainerModule>): void {
    const getHelpers = this._getContainerModuleHelpersFactory();

    for (const currentModule of modules) {
      const containerModuleHelpers = getHelpers(currentModule.id);

      currentModule.registry(
        containerModuleHelpers.bindFunction as interfaces.Bind,
        containerModuleHelpers.unbindFunction,
        containerModuleHelpers.isboundFunction,
        containerModuleHelpers.rebindFunction as interfaces.Rebind,
        containerModuleHelpers.unbindAsyncFunction,
        containerModuleHelpers.onActivationFunction as interfaces.Container["onActivation"],
        containerModuleHelpers.onDeactivationFunction as interfaces.Container["onDeactivation"],
      );
    }
  }

  public async loadAsync(
    ...modules: Array<interfaces.AsyncContainerModule>
  ): Promise<void> {
    const getHelpers = this._getContainerModuleHelpersFactory();

    for (const currentModule of modules) {
      const containerModuleHelpers = getHelpers(currentModule.id);

      await currentModule.registry(
        containerModuleHelpers.bindFunction as interfaces.Bind,
        containerModuleHelpers.unbindFunction,
        containerModuleHelpers.isboundFunction,
        containerModuleHelpers.rebindFunction as interfaces.Rebind,
        containerModuleHelpers.unbindAsyncFunction,
        containerModuleHelpers.onActivationFunction as interfaces.Container["onActivation"],
        containerModuleHelpers.onDeactivationFunction as interfaces.Container["onDeactivation"],
      );
    }
  }

  public unload(...modules: Array<interfaces.ContainerModuleBase>): void {
    modules.forEach((module) => {
      const deactivations = this._removeModuleBindings(module.id);
      this._deactivateSingletons(deactivations);

      this._removeModuleHandlers(module.id);
    });
  }

  public async unloadAsync(
    ...modules: Array<interfaces.ContainerModuleBase>
  ): Promise<void> {
    for (const module of modules) {
      const deactivations = this._removeModuleBindings(module.id);
      await this._deactivateSingletonsAsync(deactivations);

      this._removeModuleHandlers(module.id);
    }
  }

  // Registers a type binding
  public bind<T>(
    serviceIdentifier: interfaces.ServiceIdentifier<T>,
  ): interfaces.BindingToSyntax<T> {
    const scope = this.options.defaultScope || Scope.Transient;
    const binding = new Binding<T>(serviceIdentifier, scope);
    binding.afterStart = this._started;
    this._bindingDictionary.add(serviceIdentifier, binding as Binding<unknown>);
    return new BindingToSyntax<T>(binding);
  }

  public rebind<T>(
    serviceIdentifier: interfaces.ServiceIdentifier<T>,
  ): interfaces.BindingToSyntax<T> {
    this.unbind(serviceIdentifier);
    return this.bind(serviceIdentifier);
  }

  public async rebindAsync<T>(
    serviceIdentifier: interfaces.ServiceIdentifier<T>,
  ): Promise<interfaces.BindingToSyntax<T>> {
    await this.unbindAsync(serviceIdentifier);
    return this.bind(serviceIdentifier);
  }

  // Removes a type binding from the registry by its key
  public unbind(serviceIdentifier: interfaces.ServiceIdentifier): void {
    if (this._bindingDictionary.hasKey(serviceIdentifier)) {
      const bindings = this._bindingDictionary.get(serviceIdentifier);

      this._deactivateSingletons(bindings);
    }

    this._removeServiceFromDictionary(serviceIdentifier);
  }

  public async unbindAsync(
    serviceIdentifier: interfaces.ServiceIdentifier,
  ): Promise<void> {
    if (this._bindingDictionary.hasKey(serviceIdentifier)) {
      const bindings = this._bindingDictionary.get(serviceIdentifier);

      await this._deactivateSingletonsAsync(bindings);
    }

    this._removeServiceFromDictionary(serviceIdentifier);
  }

  // Removes all the type bindings from the registry
  public unbindAll(): void {
    this._bindingDictionary.traverse((_key, value) => {
      this._deactivateSingletons(value);
    });

    this._bindingDictionary = new Lookup<Binding<unknown>>();
  }

  public async unbindAllAsync(): Promise<void> {
    const promises: Array<Promise<void>> = [];

    this._bindingDictionary.traverse((_key, value) => {
      promises.push(this._deactivateSingletonsAsync(value));
    });

    await waitForEach(promises, LATE_REMOVAL);

    this._bindingDictionary = new Lookup<Binding<unknown>>();
  }

  public onActivation<T>(
    serviceIdentifier: interfaces.ServiceIdentifier<T>,
    onActivation: interfaces.BindingActivation<T>,
  ): void {
    this._activations.add(
      serviceIdentifier,
      onActivation as interfaces.BindingActivation<unknown>,
    );
  }

  public onDeactivation<T>(
    serviceIdentifier: interfaces.ServiceIdentifier<T>,
    onDeactivation: interfaces.BindingDeactivation<T>,
  ): void {
    this._deactivations.add(
      serviceIdentifier,
      onDeactivation as interfaces.BindingDeactivation<unknown>,
    );
  }

  // Allows to check if there are bindings available for serviceIdentifier
  public isBound(
    serviceIdentifier: interfaces.ServiceIdentifier<unknown>,
  ): boolean {
    let bound = this._bindingDictionary.hasKey(serviceIdentifier);
    if (!bound && this.parent) {
      bound = this.parent.isBound(serviceIdentifier);
    }
    return bound;
  }

  // check binding dependency only in current container
  public isCurrentBound<T>(
    serviceIdentifier: interfaces.ServiceIdentifier<T>,
  ): boolean {
    return this._bindingDictionary.hasKey(serviceIdentifier);
  }

  public isBoundNamed(
    serviceIdentifier: interfaces.ServiceIdentifier,
    named: string | number | symbol,
  ): boolean {
    return this.isBoundTagged(serviceIdentifier, METADATA_KEY.NAMED_TAG, named);
  }

  // Check if a binding with a complex constraint is available without throwing a error. Ancestors are also verified.
  public isBoundTagged(
    serviceIdentifier: interfaces.ServiceIdentifier,
    key: string | number | symbol,
    value: unknown,
  ): boolean {
    let bound = false;

    // verify if there are bindings available for serviceIdentifier on current binding dictionary
    if (this._bindingDictionary.hasKey(serviceIdentifier)) {
      const bindings = this._bindingDictionary.get(serviceIdentifier);
      const request = createMockRequest(this, serviceIdentifier, key, value);
      bound = bindings.some((b) => b.constraint(request));
    }

    // verify if there is a parent container that could solve the request
    if (!bound && this.parent) {
      bound = this.parent.isBoundTagged(serviceIdentifier, key, value);
    }

    return bound;
  }

  public snapshot(): void {
    this._snapshots.push(
      ContainerSnapshot.of(
        this._bindingDictionary.clone(),
        this._middleware,
        this._activations.clone(),
        this._deactivations.clone(),
        this._moduleActivationStore.clone(),
      ),
    );
  }

  public restore(): void {
    const snapshot = this._snapshots.pop();
    if (snapshot === undefined) {
      throw new Error(ERROR_MSGS.NO_MORE_SNAPSHOTS_AVAILABLE);
    }
    this._bindingDictionary = snapshot.bindings;
    this._activations = snapshot.activations;
    this._deactivations = snapshot.deactivations;
    this._middleware = snapshot.middleware;
    this._moduleActivationStore = snapshot.moduleActivationStore;
  }

  public createChild(
    containerOptions?: interfaces.ContainerOptions,
  ): Container {
    const child = new Container(containerOptions || this.options);
    child.parent = this;
    child._started = this._started;
    return child;
  }

  public applyMiddleware(...middlewares: Array<interfaces.Middleware>): void {
    const initial: interfaces.Next = this._middleware
      ? this._middleware
      : this._planAndResolve();
    this._middleware = middlewares.reduce((prev, curr) => curr(prev), initial);
  }

  public applyCustomMetadataReader(
    metadataReader: interfaces.MetadataReader,
  ): void {
    this._metadataReader = metadataReader;
  }

  // Resolves a dependency by its runtime identifier
  // The runtime identifier must be associated with only one binding
  // use getAll when the runtime identifier is associated with multiple bindings
  public get<T>(serviceIdentifier: interfaces.ServiceIdentifier<T>): T {
    const getArgs = this._getNotAllArgs(serviceIdentifier, false);

    return this._getButThrowIfAsync<T>(getArgs) as T;
  }

  public async getAsync<T>(
    serviceIdentifier: interfaces.ServiceIdentifier<T>,
  ): Promise<T> {
    const getArgs = this._getNotAllArgs(serviceIdentifier, false);

    return this._get<T>(getArgs) as Promise<T> | T;
  }

  public getTagged<T>(
    serviceIdentifier: interfaces.ServiceIdentifier<T>,
    key: string | number | symbol,
    value: unknown,
  ): T {
    const getArgs = this._getNotAllArgs(serviceIdentifier, false, key, value);

    return this._getButThrowIfAsync<T>(getArgs) as T;
  }

  public async getTaggedAsync<T>(
    serviceIdentifier: interfaces.ServiceIdentifier<T>,
    key: string | number | symbol,
    value: unknown,
  ): Promise<T> {
    const getArgs = this._getNotAllArgs(serviceIdentifier, false, key, value);

    return this._get<T>(getArgs) as Promise<T> | T;
  }

  public getNamed<T>(
    serviceIdentifier: interfaces.ServiceIdentifier<T>,
    named: string | number | symbol,
  ): T {
    return this.getTagged<T>(serviceIdentifier, METADATA_KEY.NAMED_TAG, named);
  }

  public getNamedAsync<T>(
    serviceIdentifier: interfaces.ServiceIdentifier<T>,
    named: string | number | symbol,
  ): Promise<T> {
    return this.getTaggedAsync<T>(
      serviceIdentifier,
      METADATA_KEY.NAMED_TAG,
      named,
    );
  }

  // Resolves a dependency by its runtime identifier
  // The runtime identifier can be associated with one or multiple bindings
  public getAll<T>(
    serviceIdentifier: interfaces.ServiceIdentifier<T>,
  ): Array<T> {
    const getArgs = this._getAllArgs(serviceIdentifier);

    return this._getButThrowIfAsync<T>(getArgs) as Array<T>;
  }

  public getAllAsync<T>(
    serviceIdentifier: interfaces.ServiceIdentifier<T>,
  ): Promise<Array<T>> {
    const getArgs = this._getAllArgs(serviceIdentifier);

    return this._getAll(getArgs);
  }

  public getAllTagged<T>(
    serviceIdentifier: interfaces.ServiceIdentifier<T>,
    key: string | number | symbol,
    value: unknown,
  ): Array<T> {
    const getArgs = this._getNotAllArgs(serviceIdentifier, true, key, value);

    return this._getButThrowIfAsync<T>(getArgs) as Array<T>;
  }

  public getAllTaggedAsync<T>(
    serviceIdentifier: interfaces.ServiceIdentifier<T>,
    key: string | number | symbol,
    value: unknown,
  ): Promise<Array<T>> {
    const getArgs = this._getNotAllArgs(serviceIdentifier, true, key, value);

    return this._getAll(getArgs);
  }

  public getAllNamed<T>(
    serviceIdentifier: interfaces.ServiceIdentifier<T>,
    named: string | number | symbol,
  ): Array<T> {
    return this.getAllTagged<T>(
      serviceIdentifier,
      METADATA_KEY.NAMED_TAG,
      named,
    );
  }

  public getAllNamedAsync<T>(
    serviceIdentifier: interfaces.ServiceIdentifier<T>,
    named: string | number | symbol,
  ): Promise<Array<T>> {
    return this.getAllTaggedAsync<T>(
      serviceIdentifier,
      METADATA_KEY.NAMED_TAG,
      named,
    );
  }

  public resolve<T>(constructorFunction: interfaces.Newable<T>): T {
    const isBound = this.isBound(constructorFunction);
    if (!isBound) {
      this.bind<T>(constructorFunction).toSelf();
    }
    const resolved = this.get<T>(constructorFunction);
    if (!isBound) {
      this.unbind(constructorFunction);
    }
    return resolved;
  }

  private _preDestroy<T>(
    constructor: NewableFunction,
    instance: T,
  ): Promise<void> | void {
    if (Reflect.hasMetadata(METADATA_KEY.PRE_DESTROY, constructor)) {
      const data: interfaces.Metadata = Reflect.getMetadata(
        METADATA_KEY.PRE_DESTROY,
        constructor,
      );
      return (instance as interfaces.Instance<T>)[data.value as string]?.();
    }
  }
  private _removeModuleHandlers(moduleId: number): void {
    const moduleActivationsHandlers =
      this._moduleActivationStore.remove(moduleId);

    this._activations.removeIntersection(
      moduleActivationsHandlers.onActivations,
    );
    this._deactivations.removeIntersection(
      moduleActivationsHandlers.onDeactivations,
    );
  }

  private _removeModuleBindings(
    moduleId: number,
  ): Array<interfaces.Binding<unknown>> {
    return this._bindingDictionary.removeByCondition(
      (binding) => binding.moduleId === moduleId,
    );
  }

  private _deactivate<T>(
    binding: Binding<T>,
    instance: T,
  ): void | Promise<void> {
    const constructor: NewableFunction =
      Object.getPrototypeOf(instance).constructor;

    try {
      if (this._deactivations.hasKey(binding.serviceIdentifier)) {
        const result = this._deactivateContainer(
          instance,
          this._deactivations.get(binding.serviceIdentifier).values(),
        );

        if (isPromise(result)) {
          return this._handleDeactivationError(
            result.then(() =>
              this._propagateContainerDeactivationThenBindingAndPreDestroyAsync(
                binding,
                instance,
                constructor,
              ),
            ),
            constructor,
          );
        }
      }

      const propagateDeactivationResult =
        this._propagateContainerDeactivationThenBindingAndPreDestroy(
          binding,
          instance,
          constructor,
        );

      if (isPromise(propagateDeactivationResult)) {
        return this._handleDeactivationError(
          propagateDeactivationResult,
          constructor,
        );
      }
    } catch (ex) {
      if (ex instanceof Error) {
        throw new Error(
          ERROR_MSGS.ON_DEACTIVATION_ERROR(constructor.name, ex.message),
        );
      }
    }
  }

  private async _handleDeactivationError(
    asyncResult: Promise<void>,
    constructor: NewableFunction,
  ): Promise<void> {
    try {
      await asyncResult;
    } catch (ex) {
      if (ex instanceof Error) {
        throw new Error(
          ERROR_MSGS.ON_DEACTIVATION_ERROR(constructor.name, ex.message),
        );
      }
    }
  }

  private _deactivateContainer<T>(
    instance: T,
    deactivationsIterator: IterableIterator<
      interfaces.BindingDeactivation<unknown>
    >,
  ): void | Promise<void> {
    let deactivation = deactivationsIterator.next();

    while (deactivation.value) {
      const result = deactivation.value(instance);

      if (isPromise(result)) {
        return result.then(() =>
          this._deactivateContainerAsync(instance, deactivationsIterator),
        );
      }

      deactivation = deactivationsIterator.next();
    }
  }

  private async _deactivateContainerAsync<T>(
    instance: T,
    deactivationsIterator: IterableIterator<
      interfaces.BindingDeactivation<unknown>
    >,
  ): Promise<void> {
    let deactivation = deactivationsIterator.next();

    while (deactivation.value) {
      await deactivation.value(instance);
      deactivation = deactivationsIterator.next();
    }
  }

  private _getContainerModuleHelpersFactory() {
    const setModuleId = (
      bindingToSyntax: interfaces.BindingToSyntax<unknown>,
      moduleId: interfaces.ContainerModuleBase["id"],
    ): void => {
      // TODO: Implement an internal type `_BindingToSyntax<T>` wherein this member
      // can be public. Let `BindingToSyntax<T>` be the presentational type that
      // depends on it, and does not expose this member as public.
      (
        bindingToSyntax as unknown as {
          _binding: { moduleId: interfaces.ContainerModuleBase["id"] };
        }
      )._binding.moduleId = moduleId;
    };

    const getBindFunction =
      <T>(moduleId: interfaces.ContainerModuleBase["id"]) =>
      (serviceIdentifier: interfaces.ServiceIdentifier): BindingToSyntax<T> => {
        const bindingToSyntax = this.bind(serviceIdentifier);
        setModuleId(bindingToSyntax, moduleId);
        return bindingToSyntax as BindingToSyntax<T>;
      };

    const getUnbindFunction =
      () =>
      (serviceIdentifier: interfaces.ServiceIdentifier): void => {
        return this.unbind(serviceIdentifier);
      };

    const getUnbindAsyncFunction =
      () =>
      (serviceIdentifier: interfaces.ServiceIdentifier): Promise<void> => {
        return this.unbindAsync(serviceIdentifier);
      };

    const getIsboundFunction =
      () =>
      (serviceIdentifier: interfaces.ServiceIdentifier): boolean => {
        return this.isBound(serviceIdentifier);
      };

    const getRebindFunction =
      <T = unknown>(moduleId: interfaces.ContainerModuleBase["id"]) =>
      (serviceIdentifier: interfaces.ServiceIdentifier): BindingToSyntax<T> => {
        const bindingToSyntax = this.rebind(serviceIdentifier);
        setModuleId(bindingToSyntax, moduleId);
        return bindingToSyntax as BindingToSyntax<T>;
      };

    const getOnActivationFunction =
      (moduleId: interfaces.ContainerModuleBase["id"]) =>
      (
        serviceIdentifier: interfaces.ServiceIdentifier,
        onActivation: interfaces.BindingActivation,
      ): void => {
        this._moduleActivationStore.addActivation(
          moduleId,
          serviceIdentifier,
          onActivation,
        );
        this.onActivation(serviceIdentifier, onActivation);
      };

    const getOnDeactivationFunction =
      (moduleId: interfaces.ContainerModuleBase["id"]) =>
      (
        serviceIdentifier: interfaces.ServiceIdentifier,
        onDeactivation: interfaces.BindingDeactivation,
      ): void => {
        this._moduleActivationStore.addDeactivation(
          moduleId,
          serviceIdentifier,
          onDeactivation,
        );
        this.onDeactivation(serviceIdentifier, onDeactivation);
      };

    // eslint-disable-next-line @typescript-eslint/explicit-function-return-type
    return (mId: interfaces.ContainerModuleBase["id"]) => ({
      bindFunction: getBindFunction(mId),
      isboundFunction: getIsboundFunction(),
      onActivationFunction: getOnActivationFunction(mId),
      onDeactivationFunction: getOnDeactivationFunction(mId),
      rebindFunction: getRebindFunction(mId),
      unbindFunction: getUnbindFunction(),
      unbindAsyncFunction: getUnbindAsyncFunction(),
    });
  }
  private _getAll<T>(getArgs: GetArgs<T>): Promise<Array<T>> {
    const running = this._get<T>(getArgs) as Array<Promise<T> | T>;
    return Promise.all(running).catch((first: unknown) => {
      logLateErrors(running, LATE_CREATION, first);
      throw first;
    });
  }
  // Prepares arguments required for resolution and
  // delegates resolution to _middleware if available
  // otherwise it delegates resolution to _planAndResolve
  private _get<T>(getArgs: GetArgs<T>): interfaces.ContainerResolution<T> {
    const planAndResolveArgs: interfaces.NextArgs<T> = {
      ...getArgs,
      contextInterceptor: (context) => context,
      targetType: TargetTypeEnum.Variable,
    };
    if (this._middleware) {
      const middlewareResult = this._middleware(planAndResolveArgs);
      if (middlewareResult === undefined || middlewareResult === null) {
        throw new Error(ERROR_MSGS.INVALID_MIDDLEWARE_RETURN);
      }
      return middlewareResult as interfaces.ContainerResolution<T>;
    }

    return this._planAndResolve<T>()(planAndResolveArgs);
  }

  private _getButThrowIfAsync<T>(getArgs: GetArgs<T>): T | Array<T> {
    const result = this._get<T>(getArgs);

    if (isPromiseOrContainsPromise<T>(result)) {
      logLateErrors([result], LATE_SYNC_CREATION);
      throw new Error(ERROR_MSGS.LAZY_IN_SYNC(getArgs.serviceIdentifier));
    }

    return result as T | Array<T>;
  }

  private _getAllArgs<T>(
    serviceIdentifier: interfaces.ServiceIdentifier<T>,
  ): GetArgs<T> {
    const getAllArgs: GetArgs<T> = {
      avoidConstraints: true,
      isMultiInject: true,
      serviceIdentifier,
    };

    return getAllArgs;
  }

  private _getNotAllArgs<T>(
    serviceIdentifier: interfaces.ServiceIdentifier<T>,
    isMultiInject: boolean,
    key?: string | number | symbol | undefined,
    value?: unknown,
  ): GetArgs<T> {
    const getNotAllArgs: GetArgs<T> = {
      avoidConstraints: false,
      isMultiInject,
      serviceIdentifier,
      key,
      value,
    };

    return getNotAllArgs;
  }

  // Planner creates a plan and Resolver resolves a plan
  // one of the jobs of the Container is to links the Planner
  // with the Resolver and that is what this function is about
  private _planAndResolve<T = unknown>(): (
    args: interfaces.NextArgs<T>,
  ) => interfaces.ContainerResolution<T> {
    return (args: interfaces.NextArgs<T>) => {
      // create a plan
      let context = plan(
        this._metadataReader,
        this,
        args.isMultiInject,
        args.targetType,
        args.serviceIdentifier,
        args.key,
        args.value,
        args.avoidConstraints,
      );

      // apply context interceptor
      context = args.contextInterceptor(context);

      // resolve plan
      const result = resolve<T>(context);

      return result;
    };
  }

  private _deactivateIfSingleton(
    binding: Binding<unknown>,
    onCreationFailed?: () => void,
  ): Promise<void> | void {
    if (!binding.activated) {
      return;
    }

    if (isPromise(binding.cache)) {
      return binding.cache.then(
        (resolved) => this._deactivate(binding, resolved),
        onCreationFailed,
      );
    }

    return this._deactivate(binding, binding.cache);
  }

  private _deactivateSingletons(bindings: Array<Binding<unknown>>): void {
    for (const binding of bindings) {
      // Nobody gets this promise. When the creation fails there is nothing to
      // deactivate, and who asked for the instance has the error.
      const result = this._deactivateIfSingleton(binding, () => {});

      if (isPromise(result)) {
        logLateErrors([result], LATE_SYNC_REMOVAL);
        throw new Error(ERROR_MSGS.ASYNC_UNBIND_REQUIRED);
      }
    }
  }

  private async _deactivateSingletonsAsync(
    bindings: Array<Binding<unknown>>,
  ): Promise<void> {
    // Deactivation is synchronous for some bindings and asynchronous for others.
    const running = startEach(
      bindings,
      (b) => this._deactivateIfSingleton(b),
      LATE_REMOVAL,
    );
    await waitForEach(running, LATE_REMOVAL);
  }

  private _propagateContainerDeactivationThenBindingAndPreDestroy<T>(
    binding: Binding<T>,
    instance: T,
    constructor: NewableFunction,
  ): void | Promise<void> {
    if (this.parent) {
      return this._deactivate.bind(this.parent)(binding, instance);
    } else {
      return this._bindingDeactivationAndPreDestroy(
        binding,
        instance,
        constructor,
      );
    }
  }

  private async _propagateContainerDeactivationThenBindingAndPreDestroyAsync<T>(
    binding: Binding<T>,
    instance: T,
    constructor: NewableFunction,
  ): Promise<void> {
    if (this.parent) {
      await this._deactivate.bind(this.parent)(binding, instance);
    } else {
      await this._bindingDeactivationAndPreDestroyAsync(
        binding,
        instance,
        constructor,
      );
    }
  }

  private _removeServiceFromDictionary(
    serviceIdentifier: interfaces.ServiceIdentifier,
  ): void {
    try {
      this._bindingDictionary.remove(serviceIdentifier);
    } catch (e) {
      throw new Error(
        `${ERROR_MSGS.CANNOT_UNBIND} ${getServiceIdentifierAsString(serviceIdentifier)}`,
      );
    }
  }

  private _bindingDeactivationAndPreDestroy<T>(
    binding: Binding<T>,
    instance: T,
    constructor: NewableFunction,
  ): void | Promise<void> {
    if (typeof binding.onDeactivation === "function") {
      const result = binding.onDeactivation(instance);

      if (isPromise(result)) {
        return result.then(() => this._preDestroy(constructor, instance));
      }
    }

    return this._preDestroy(constructor, instance);
  }

  private async _bindingDeactivationAndPreDestroyAsync<T>(
    binding: Binding<T>,
    instance: T,
    constructor: NewableFunction,
  ): Promise<void> {
    if (typeof binding.onDeactivation === "function") {
      await binding.onDeactivation(instance);
    }

    await this._preDestroy(constructor, instance);
  }
}

export { Container };
