import { inject, injectable } from "../di/inversify.js";
import { Logger } from "../provider/logger/logger.provider.js";
import type { IGuard, GuardClass, GuardContext } from "./guard.interface.js";
import { GuardResult } from "./guard.interface.js";
import { toGuardResult } from "./to-guard-result.js";
import { GuardRegistry } from "./guard-registry.js";
import { GuardCache } from "./services/guard-cache.js";
import type { IGuardCache } from "./services/guard-cache.interface.js";

/** The part of a scope that no other process has. */
const PROCESS = Math.random().toString(36).slice(2);

/**
 * Executor for running guards in priority order with caching support
 */
@injectable()
export class GuardExecutor {
  /**
   * What the guards answered, by the request itself. Its id is not enough: an
   * application may take that from a header, so two callers can have the same.
   * An entry goes when the request does.
   */
  private readonly results = new WeakMap<object, Map<string, GuardResult>>();
  /** For a cache of the application's own: a scope that is one request's alone. */
  private readonly scopes = new WeakMap<object, string>();
  private requests = 0;
  /** Each guard's number, so that two of one class do not share an answer. */
  private readonly identities = new WeakMap<object, number>();
  private lastIdentity = 0;

  constructor(
    @inject(GuardRegistry) private registry: GuardRegistry,
    @inject("IGuardCache") private cache: IGuardCache,
    @inject(Logger) private logger: Logger,
  ) {}

  /**
   * Execute guards in priority order with caching support
   * @param guards - Array of guard classes or instances
   * @param context - Guard context with request, principal, container, and scope
   * @returns GuardResult indicating if access is allowed
   */
  async execute(
    guards: Array<GuardClass | IGuard>,
    context: GuardContext,
  ): Promise<GuardResult> {
    if (guards.length === 0) {
      return GuardResult.allow();
    }

    // 1. Resolve guards and sort by priority
    const resolvedGuards = guards
      .map((g) => this.registry.get(g))
      .sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100));

    // 2. Execute guards sequentially
    for (const guard of resolvedGuards) {
      try {
        // Check cache if cacheable
        if (guard.cacheable) {
          const cacheKey = guard.cacheKey
            ? guard.cacheKey(context)
            : this.defaultCacheKey(guard, context);
          const cached = this.recall(context.request, cacheKey);
          if (cached !== null) {
            if (!cached.allowed) {
              return cached;
            }
            continue; // Allow, check next guard
          }
        }

        // Execute guard
        const result = await guard.canActivate(context);
        const guardResult = toGuardResult(result);

        // Cache result if cacheable and allowed
        if (guard.cacheable && guardResult.allowed) {
          const cacheKey = guard.cacheKey
            ? guard.cacheKey(context)
            : this.defaultCacheKey(guard, context);
          this.remember(context.request, cacheKey, guardResult);
        }

        // Early exit on deny
        if (!guardResult.allowed) {
          return guardResult;
        }
      } catch (error) {
        this.logger.error(
          `Guard ${guard.constructor.name} threw an error: ${error}`,
          "guard-executor",
        );
        // On error, deny access for security
        return GuardResult.deny();
      }
    }

    return GuardResult.allow();
  }

  private recall(request: object, key: string): GuardResult | null {
    if (!(this.cache instanceof GuardCache))
      return this.cache.get(this.scopeOf(request), key);
    return this.results.get(request)?.get(key) ?? null;
  }

  private remember(request: object, key: string, result: GuardResult): void {
    if (!(this.cache instanceof GuardCache)) {
      this.cache.set(this.scopeOf(request), key, result);
      return;
    }
    const results = this.results.get(request) ?? new Map();
    this.results.set(request, results.set(key, result));
  }

  private scopeOf(request: object): string {
    let scope = this.scopes.get(request);
    if (scope === undefined) {
      scope = `${PROCESS}-${++this.requests}`;
      this.scopes.set(request, scope);
    }
    return scope;
  }

  /**
   * A number of its own for each guard.
   * @private
   */
  private identify(guard: object): number {
    let id = this.identities.get(guard);
    if (id === undefined) {
      id = ++this.lastIdentity;
      this.identities.set(guard, id);
    }
    return id;
  }

  /**
   * Generate default cache key for guard. Two guards of the same class can
   * check different things, so each instance has its own key.
   * @private
   */
  private defaultCacheKey(guard: IGuard, context: GuardContext): string {
    return `${guard.constructor.name}#${this.identify(guard)}:${context.route.method}:${context.route.path}`;
  }
}
