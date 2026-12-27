import { inject, injectable } from "../di/inversify.js";
import { textOf } from "../error/problem.js";
import { Logger } from "../provider/logger/logger.provider.js";
import type { IGuard, GuardClass, GuardContext } from "./guard.interface.js";
import { GuardResult } from "./guard.interface.js";
import { toGuardResult } from "./to-guard-result.js";
import { GuardRegistry } from "./guard-registry.js";
import { GuardCache, refuseOverrides } from "./services/guard-cache.js";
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
  /**
   * For a cache of the application's own: a scope that is one request's alone,
   * and `null` once its response closed.
   */
  private readonly scopes = new WeakMap<object, string | null>();
  /** By connection: its requests whose answer waits for an earlier one's. */
  private readonly queued = new WeakMap<object, Set<GuardContext["request"]>>();
  private requests = 0;
  /** Each guard's number, so that two of one class do not share an answer. */
  private readonly identities = new WeakMap<object, number>();
  private lastIdentity = 0;

  constructor(
    @inject(GuardRegistry) private registry: GuardRegistry,
    @inject("IGuardCache") private cache: IGuardCache,
    @inject(Logger) private logger: Logger,
  ) {
    // setupAuthorization() sees neither a factory's cache nor a method
    // written as a field, nor a cache that is bound after it.
    refuseOverrides(cache);
  }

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
          const cached = this.recall(context, cacheKey);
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
          this.remember(context, cacheKey, guardResult);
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

  private recall(context: GuardContext, key: string): GuardResult | null {
    if (!(this.cache instanceof GuardCache)) {
      const scope = this.scopeOf(context);
      return scope === null ? null : this.cache.get(scope, key);
    }
    return this.results.get(context.request)?.get(key) ?? null;
  }

  private remember(
    context: GuardContext,
    key: string,
    result: GuardResult,
  ): void {
    if (!(this.cache instanceof GuardCache)) {
      const scope = this.scopeOf(context);
      if (scope !== null) this.cache.set(scope, key, result);
      return;
    }
    const results = this.results.get(context.request) ?? new Map();
    this.results.set(context.request, results.set(key, result));
  }

  /**
   * The request's scope in the application's own cache, or `null` when its
   * response is closed: nothing would clear what is kept from then on.
   */
  private scopeOf({ request, response }: GuardContext): string | null {
    const known = this.scopes.get(request);
    if (known !== undefined) return known;

    // Without a socket the answer waits for an earlier one on the connection.
    // Before Node 24 it never closes when the caller goes away meanwhile.
    const connection = response?.socket === null ? request.socket : undefined;
    if (response?.closed || connection?.destroyed) {
      this.scopes.set(request, null);
      return null;
    }

    const scope = `${PROCESS}-${++this.requests}`;
    this.scopes.set(request, scope);
    // A context built by hand can have no response, or one without events.
    response?.once?.("close", () => this.forget(request));
    if (connection) this.forgetWith(connection, request);
    return scope;
  }

  /** Forget a request when its connection closes: one listener for them all. */
  private forgetWith(
    connection: GuardContext["request"]["socket"],
    request: GuardContext["request"],
  ): void {
    const waiting = this.queued.get(connection);
    if (waiting) {
      waiting.add(request);
      return;
    }
    const requests = new Set([request]);
    this.queued.set(connection, requests);
    connection.once?.("close", () => {
      for (const each of requests) this.forget(each);
    });
  }

  /** Have the application's own cache clear the request's scope, once. */
  private forget(request: GuardContext["request"]): void {
    const scope = this.scopes.get(request);
    if (!scope) return;
    this.scopes.set(request, null);
    this.queued.get(request.socket)?.delete(request);
    try {
      // Declared void, which an async method satisfies too.
      const cleared = this.cache.clearScope(scope) as void | Promise<void>;
      cleared?.then?.(undefined, (error) => this.reportUncleared(error));
    } catch (error) {
      this.reportUncleared(error);
    }
  }

  private reportUncleared(error: unknown): void {
    this.logger.error(
      `${this.cache.constructor?.name ?? "IGuardCache"}.clearScope() failed, so the cache may keep the results of a request that ended: ${textOf(error)}`,
      "guard-executor",
    );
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
