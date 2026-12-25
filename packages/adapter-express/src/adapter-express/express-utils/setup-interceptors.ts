import { interfaces } from "@expressots/core";
import {
  InterceptorRegistry,
  InterceptorExecutor,
  PerformanceInterceptorService,
  PerformanceInterceptor,
  LoggingInterceptor,
  TimeoutInterceptor,
  IInterceptor,
  startupWarning,
} from "@expressots/core";

/**
 * Type for interceptor classes that can be registered.
 * Accepts any class constructor, including those with DI-injected dependencies.
 * The DI container resolves constructor parameters at runtime.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type InterceptorClass = new (...args: Array<any>) => IInterceptor;

/**
 * Built-in interceptor types that can be enabled via configuration.
 *
 * @public API
 */
export type BuiltInInterceptor = "performance" | "logging" | "timeout";

/**
 * Configuration options for the interceptor system setup.
 *
 * @public API
 */
export interface InterceptorSystemOptions {
  /**
   * The built-in interceptors to bind and create now. A route runs one only if
   * it, or its controller, names it: `@UseInterceptors(LoggingInterceptor)`.
   * That is enough: a route may name one that has no entry here.
   *
   * Performance and timeout need a route without a guard. For your own timeout,
   * name `new TimeoutInterceptor({ timeout: 5000 })` on the route.
   */
  builtIn?: {
    performance?: boolean;
    logging?: boolean;
    timeout?:
      | boolean
      | {
          /**
           * @deprecated Has no effect, and the start says so (EXP4017): name
           * `new TimeoutInterceptor({ timeout: 5000 })` on the route instead.
           * Will be removed in 5.0.
           */
          defaultTimeout?: number;
        };
  };

  /**
   * Custom interceptor classes to register.
   * These will be bound as singletons and auto-discovered.
   * Supports classes with DI-injected constructor dependencies.
   *
   * @example
   * ```typescript
   * customInterceptors: [HeadersInterceptor, AuditInterceptor]
   * ```
   */
  customInterceptors?: Array<InterceptorClass>;

  /**
   * Auto-discover interceptors from the container.
   * When true, reads the `@Interceptor()` priority of every class bound in it.
   * @default true
   */
  autoDiscover?: boolean;
}

/**
 * Result of interceptor system setup.
 *
 * @public API
 */
export interface InterceptorSystemSetupResult {
  /**
   * The interceptor registry instance.
   */
  registry: InterceptorRegistry;

  /**
   * The interceptor executor instance.
   */
  executor: InterceptorExecutor;

  /**
   * Number of interceptors registered.
   */
  interceptorsRegistered: number;
}

/**
 * Set up the ExpressoTS Interceptor System with zero boilerplate.
 *
 * This function:
 * 1. Registers all interceptor infrastructure (InterceptorRegistry, InterceptorExecutor)
 * 2. Binds the built-in interceptors named in `builtIn`
 * 3. Binds custom interceptor classes
 * 4. Initializes the interceptor registry
 *
 * It applies none of them: a route runs those its `@UseInterceptors()` names.
 * A `bind()` or `rebind()` of your own for one of these classes, or for
 * `PerformanceInterceptorService`, takes its place, up to the first request
 * that runs it. A subclass of `PerformanceInterceptor` that this call creates
 * keeps the service it was created with.
 *
 * @param container - The DI container
 * @param options - Configuration options for the interceptor system
 * @returns Setup result with references to interceptor services
 *
 * @example
 * ```typescript
 * export class App extends AppExpress {
 *   async configureServices(): Promise<void> {
 *     // Simple setup with performance interceptor
 *     setupInterceptorsForExpress(this.config.Container, {
 *       builtIn: { performance: true }
 *     });
 *
 *     // Full setup with custom interceptors
 *     setupInterceptorsForExpress(this.config.Container, {
 *       builtIn: { performance: true, logging: true },
 *       customInterceptors: [HeadersInterceptor, AuditInterceptor]
 *     });
 *   }
 * }
 * ```
 *
 * @public API
 */
export function setupInterceptorsForExpress(
  container: interfaces.Container,
  options: InterceptorSystemOptions = {},
): InterceptorSystemSetupResult {
  // Default options
  const config: InterceptorSystemOptions = {
    autoDiscover: true,
    ...options,
  };

  let interceptorsRegistered = 0;

  // Register InterceptorRegistry (singleton)
  if (!container.isBound(InterceptorRegistry)) {
    container.bind(InterceptorRegistry).toSelf().inSingletonScope();
  }

  // Register InterceptorExecutor (singleton)
  if (!container.isBound(InterceptorExecutor)) {
    container.bind(InterceptorExecutor).toSelf().inSingletonScope();
  }

  // Get instances
  const registry = container.get(InterceptorRegistry);
  const executor = container.get(InterceptorExecutor);

  // Register PerformanceInterceptorService (needed by PerformanceInterceptor)
  if (!container.isBound(PerformanceInterceptorService)) {
    registry.bindDefault(PerformanceInterceptorService);
  }

  // Register built-in interceptors if enabled
  if (config.builtIn?.performance) {
    if (!container.isBound(PerformanceInterceptor)) {
      registry.bindDefault(PerformanceInterceptor);
      interceptorsRegistered++;
    }
  }

  if (config.builtIn?.logging) {
    if (!container.isBound(LoggingInterceptor)) {
      registry.bindDefault(LoggingInterceptor);
      interceptorsRegistered++;
    }
  }

  // Register custom interceptors
  if (config.customInterceptors && config.customInterceptors.length > 0) {
    for (const interceptorClass of config.customInterceptors) {
      if (!container.isBound(interceptorClass)) {
        registry.bindDefault(interceptorClass);
        interceptorsRegistered++;
      }
    }
  }

  // Initialize registry (auto-discovers interceptors from container bindings)
  if (config.autoDiscover) {
    registry.initialize();
    // Update count from registry
    interceptorsRegistered = registry.getAll().length;
  }

  const timeout = config.builtIn?.timeout;
  if (timeout) {
    if (!container.isBound(TimeoutInterceptor)) {
      // Not toSelf(): the container has nothing for the options it can take.
      registry.bindDefault(TimeoutInterceptor, new TimeoutInterceptor());
      interceptorsRegistered++;
    }
    if (typeof timeout === "object" && timeout.defaultTimeout !== undefined) {
      warnOfDefaultTimeout(timeout.defaultTimeout);
    }
  }

  return {
    registry,
    executor,
    interceptorsRegistered,
  };
}

/** Say, in every environment, that `defaultTimeout` limits no route (EXP4017). */
function warnOfDefaultTimeout(defaultTimeout: number): void {
  startupWarning(
    "EXP4017",
    () => ({
      summary: `defaultTimeout: ${defaultTimeout} in setupInterceptorsForExpress() has no effect: no route gets this limit.`,
      details: {
        why: "a route has a limit only if it names a TimeoutInterceptor, and nothing gives that one this number. Named as a class, it waits 30000 ms.",
        fix: `put @UseInterceptors(new TimeoutInterceptor({ timeout: ${defaultTimeout} })) on each route without a guard that needs the limit, and remove defaultTimeout.`,
      },
    }),
    "defaultTimeout",
  );
}
