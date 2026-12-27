import "reflect-metadata";
import { inject, injectable, Container, interfaces } from "../di/inversify.js";
import { INJECT_TAG } from "../di/constants/metadata_keys.js";
import {
  createMockRequest,
  getBindingDictionary,
} from "../di/planning/planner.js";
import { Request } from "../di/planning/request.js";
import { Logger } from "../provider/logger/logger.provider.js";
import { INTERCEPTOR_METADATA_KEY } from "./interceptor-constants.js";
import type {
  IInterceptor,
  InterceptorClass,
  InterceptorMetadata,
} from "./interceptor.interface.js";
import { LoggingInterceptor } from "./interceptors/logging.interceptor.js";
import {
  PerformanceInterceptor,
  PerformanceInterceptorService,
} from "./interceptors/performance.interceptor.js";

/** What the container had for a class when `initialize()` created it. */
interface Discovered {
  bindings: ReadonlyArray<interfaces.Binding<unknown>>;
}

/** What is private in PerformanceInterceptor. */
interface Recording {
  metricsService: PerformanceInterceptorService;
}

/** Whether the container may use the binding for the request. */
function matches(
  binding: interfaces.Binding<unknown>,
  { parentContext, parentRequest, target }: interfaces.Request,
): boolean {
  try {
    return binding.constraint(
      new Request(
        binding.serviceIdentifier,
        parentContext,
        parentRequest,
        binding,
        target,
      ),
    );
  } catch {
    // A when() of the application's that expects a parent, for example.
    return false;
  }
}

/** The number in the `@Interceptor()` of a class itself, not of its base. */
const writtenPriority = (type: NewableFunction): number | undefined =>
  (
    Reflect.getOwnMetadata(INTERCEPTOR_METADATA_KEY.interceptor, type) as
      InterceptorMetadata | undefined
  )?.priority;

/**
 * Gives an interceptor that has no `priority` the number in `@Interceptor()`,
 * or the default. It is written on the instance, so a request that finds it
 * there looks nothing up.
 */
function prioritized(instance: IInterceptor, written?: number): IInterceptor {
  if (instance && instance.priority === undefined) {
    const own = instance.constructor && writtenPriority(instance.constructor);
    // Not an assignment, which throws for a frozen instance.
    Reflect.set(instance, "priority", written ?? own ?? 100);
  }
  return instance;
}

/**
 * Registry for auto-discovering and resolving interceptors
 *
 * @layer public
 * @audience framework-developers
 * @concept interceptor-registry
 *
 * @summary Quick Start
 * InterceptorRegistry manages interceptor discovery, registration, and resolution.
 * It automatically discovers interceptors decorated with @Interceptor() and
 * resolves them from the DI container.
 *
 * @example
 * ```typescript
 * // Get interceptor instance
 * const interceptor = registry.get(LoggingInterceptor);
 *
 * // Get all registered interceptors
 * const allInterceptors = registry.getAll();
 * ```
 *
 * @internal
 */
@injectable()
export class InterceptorRegistry {
  private interceptors: Map<NewableFunction | IInterceptor, IInterceptor> =
    new Map();
  /** What the routes run, each decided when it is first asked for. */
  private settled: Map<unknown, IInterceptor> = new Map();
  private discovered: Map<unknown, Discovered> = new Map();
  /** What the container had for the metrics when `initialize()` ran. */
  private metricsBindings: ReadonlyArray<interfaces.Binding<unknown>> = [];
  private initialized = false;

  constructor(
    @inject(Container) private container: Container,
    @inject(Logger) private logger: Logger,
  ) {}

  /**
   * Initialize registry by discovering all @Interceptor() decorated classes
   */
  initialize(): void {
    if (this.initialized) {
      return;
    }

    // Get all registered interceptors from metadata
    const registeredInterceptors =
      (Reflect.getMetadata(
        INTERCEPTOR_METADATA_KEY.interceptor,
        Reflect,
      ) as Array<InterceptorMetadata>) || [];

    for (const metadata of registeredInterceptors) {
      try {
        // Try to resolve from container
        const serviceId =
          metadata.interceptor as unknown as interfaces.ServiceIdentifier<IInterceptor>;
        if (this.container.isBound(serviceId)) {
          const instance = this.container.get<IInterceptor>(serviceId);
          prioritized(instance, metadata.priority);
          this.interceptors.set(metadata.interceptor, instance);
          this.discovered.set(metadata.interceptor, {
            bindings: this.bindingsOf(serviceId),
          });
          this.logger.debug(
            `Registered interceptor: ${metadata.interceptor.name} (priority: ${instance.priority})`,
            "interceptor-registry",
          );
        }
      } catch (error) {
        this.logger.warn(
          `Failed to resolve interceptor ${metadata.interceptor.name}: ${error}`,
          "interceptor-registry",
        );
      }
    }

    this.metricsBindings = this.bindingsOf(PerformanceInterceptorService);
    this.initialized = true;
    this.logger.debug(
      `InterceptorRegistry initialized with ${this.interceptors.size} interceptors`,
      "interceptor-registry",
    );
  }

  /**
   * Bind what `setupInterceptorsForExpress()` was asked for. The binding gives
   * way to one the application adds with `bind()`, where two would be
   * ambiguous: for a request the application's matches, and that is not for
   * a list, as `@multiInject()` is.
   *
   * @param value - The instance, for a class the container cannot create.
   * @internal
   */
  bindDefault<T>(type: interfaces.Abstract<T>, value?: T): void {
    const binding = this.container.bind<T>(type);
    const scoped =
      value === undefined
        ? binding.toSelf().inSingletonScope()
        : binding.toConstantValue(value);
    const staysFor = (request: interfaces.Request): boolean =>
      request.target.isArray() ||
      !this.bindingsOf(type).some(
        // By the constraint: container.snapshot() leaves a copy of the binding.
        (other) => other.constraint !== staysFor && matches(other, request),
      );
    scoped.when(staysFor);
  }

  /** What the container chooses from for a class. */
  private bindingsOf(
    type: interfaces.ServiceIdentifier,
  ): ReadonlyArray<interfaces.Binding<unknown>> {
    let container: interfaces.Container | null = this.container;
    while (container) {
      // Optional: a test may stand in for the container.
      const bindings = getBindingDictionary(container);
      // A copy: a later bind() adds to the list itself.
      if (bindings?.hasKey(type)) return [...bindings.get(type)];
      container = container.parent;
    }
    return [];
  }

  /**
   * The bindings a route may run the class from: not one that is only for a
   * name or a parent.
   * @internal
   */
  bindingsForRoutes(
    interceptor: InterceptorClass,
  ): Array<interfaces.Binding<unknown>> {
    const type = interceptor as interfaces.ServiceIdentifier;
    const request = createMockRequest(this.container, type, INJECT_TAG, type);
    return this.bindingsOf(type).filter((one) => matches(one, request));
  }

  /**
   * Whether the application has bound the class anew for the routes since
   * `initialize()`, and no route has run it yet.
   * @internal
   */
  isReplaced(interceptor: InterceptorClass): boolean {
    const discovered = this.discovered.get(interceptor);
    if (!discovered || this.settled.has(interceptor)) return false;
    return this.bindingsForRoutes(interceptor).some(
      (binding) => !discovered.bindings.includes(binding),
    );
  }

  /**
   * Get an interceptor instance from registry or container. The first call for
   * a class decides which instance that is: a binding made later has no effect.
   * @param interceptor - Interceptor class or instance
   * @returns Resolved interceptor instance
   */
  get(interceptor: InterceptorClass | IInterceptor): IInterceptor {
    if (typeof interceptor !== "function") {
      return prioritized(interceptor);
    }

    // One lookup: the executor asks for each interceptor of each request.
    const settled = this.settled.get(interceptor);
    if (settled) return settled;

    const held = this.interceptors.get(interceptor);
    const instance = !held
      ? this.create(interceptor)
      : this.isReplaced(interceptor)
        ? (this.replacement(interceptor) ?? held)
        : this.withLaterMetrics(interceptor, held);
    prioritized(instance, writtenPriority(interceptor));
    this.register(interceptor, instance);
    return instance;
  }

  /** From the application's later binding, or undefined when it gives none. */
  private replacement(interceptor: InterceptorClass): IInterceptor | undefined {
    try {
      return this.container.get<IInterceptor>(
        interceptor as unknown as interfaces.ServiceIdentifier<IInterceptor>,
      );
    } catch (error) {
      this.logger.warn(
        `The later binding of ${interceptor.name} gives no interceptor, so the earlier one runs: ${String(error).split("\n")[0]}`,
        "interceptor-registry",
      );
      return undefined;
    }
  }

  /**
   * `initialize()` creates PerformanceInterceptor before the application may
   * have bound a service of its own for the metrics. This gives it that one,
   * as if it were created now. One the application created keeps its own.
   *
   * So does a subclass: its constructor may have kept the service, or done
   * something that must not happen twice, which cannot be seen from here.
   */
  private withLaterMetrics(
    interceptor: InterceptorClass,
    held: IInterceptor,
  ): IInterceptor {
    if (
      held.constructor !== PerformanceInterceptor ||
      this.bindingsOf(PerformanceInterceptorService).every((binding) =>
        this.metricsBindings.includes(binding),
      )
    ) {
      return held;
    }
    const isCreatedByContainer = this.bindingsForRoutes(interceptor).some(
      ({ implementationType }) => implementationType === PerformanceInterceptor,
    );
    if (!isCreatedByContainer) return held;
    try {
      // In a child, where the class has one binding and gets a new instance.
      const child = this.container.createChild();
      child.bind(PerformanceInterceptor).toSelf();
      // Kept, not replaced: the container gives this instance to others.
      const recording = held as unknown as Recording;
      recording.metricsService = (
        child.get(PerformanceInterceptor) as unknown as Recording
      ).metricsService;
    } catch (error) {
      this.logger.warn(
        `The later binding of PerformanceInterceptorService cannot be used, so PerformanceInterceptor records in the earlier one: ${String(error).split("\n")[0]}`,
        "interceptor-registry",
      );
    }
    return held;
  }

  private create(interceptor: InterceptorClass): IInterceptor {
    // Try to resolve from container
    try {
      const serviceId =
        interceptor as unknown as interfaces.ServiceIdentifier<IInterceptor>;
      if (this.container.isBound(serviceId)) {
        return this.container.get<IInterceptor>(serviceId);
      }
    } catch (error) {
      this.logger.debug(
        `Interceptor ${interceptor.name} not bound, creating new instance`,
        "interceptor-registry",
      );
    }

    // Create new instance (for interceptors not in container)
    try {
      return this.createBuiltIn(interceptor) ?? new interceptor();
    } catch (error) {
      this.logger.error(
        `Failed to create interceptor instance ${interceptor.name}: ${error}`,
        "interceptor-registry",
      );
      throw new Error(`Cannot resolve interceptor: ${interceptor.name}`);
    }
  }

  /**
   * A built-in the container has no binding for, with what it asks for. It is
   * not bound: a binding of the framework's would make a later `bind()` by the
   * application ambiguous.
   */
  private createBuiltIn(interceptor: unknown): IInterceptor | undefined {
    if (
      interceptor !== LoggingInterceptor &&
      interceptor !== PerformanceInterceptor
    ) {
      return undefined;
    }
    const serviceId = interceptor as interfaces.ServiceIdentifier;
    if (this.container.isBound(serviceId)) return undefined;

    const logger = this.fromContainer(Logger) ?? this.logger;
    return interceptor === LoggingInterceptor
      ? new LoggingInterceptor(logger)
      : new PerformanceInterceptor(
          logger,
          this.fromContainer(PerformanceInterceptorService) ??
            new PerformanceInterceptorService(),
        );
  }

  /** Undefined for what the container does not have or cannot create. */
  private fromContainer<T>(type: interfaces.Newable<T>): T | undefined {
    try {
      return this.container.isBound(type)
        ? this.container.get(type)
        : undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * The instance the registry holds, without creating one. The routes run
   * another when {@link isReplaced} says so.
   * @internal
   */
  created(interceptor: InterceptorClass): IInterceptor | undefined {
    return this.interceptors.get(interceptor);
  }

  /**
   * Get all registered interceptors sorted by priority
   * @returns Array of interceptors sorted by priority
   */
  getAll(): Array<IInterceptor> {
    return Array.from(this.interceptors.values()).sort(
      (a, b) => (a.priority ?? 100) - (b.priority ?? 100),
    );
  }

  /**
   * Register an interceptor instance manually
   * @param key - Interceptor class or identifier
   * @param instance - Interceptor instance
   */
  register(key: NewableFunction | IInterceptor, instance: IInterceptor): void {
    this.interceptors.set(key, instance);
    this.settled.set(key, instance);
  }

  /**
   * Check if an interceptor is registered
   * @param interceptor - Interceptor class or instance
   * @returns True if registered
   */
  has(interceptor: InterceptorClass | IInterceptor): boolean {
    if (typeof interceptor !== "function") {
      return true; // Instances are always "available"
    }
    return (
      this.interceptors.has(interceptor) ||
      this.container.isBound(interceptor as interfaces.ServiceIdentifier)
    );
  }

  /**
   * Clear all registered interceptors (for testing)
   */
  clear(): void {
    this.interceptors.clear();
    this.settled.clear();
    this.discovered.clear();
    this.metricsBindings = [];
    this.initialized = false;
  }
}
