import { interfaces } from "../di/inversify.js";
import { GuardRegistry } from "./guard-registry.js";
import { GuardExecutor } from "./guard-executor.js";
import {
  GuardCache,
  refuseGuardCacheSubclass,
} from "./services/guard-cache.js";
import { PermissionService } from "./services/permission-service.js";
import { PermissionHierarchy } from "./services/permission-hierarchy.js";
import { devWarningsEnabled } from "../diagnostics/dev-warning.js";
import { Logger } from "../provider/logger/logger.provider.js";
import type { AuthorizationConfig } from "./authorization-config.interface.js";
import type { IGuardCache } from "./services/guard-cache.interface.js";
import type { IPermissionService } from "./services/permission-service.interface.js";

/** The options 5.0 removed, and what to do instead of each. */
const REMOVED = {
  enablePreloading:
    "load permissions in your AuthProvider's getUser(), and answer for them in the principal's hasPermission()",
  enableCaching:
    "set cacheable: true in the @Guard() of a guard you pass as a class, and as a property of one you pass as an instance",
  scopeExtractors:
    "bind your own IScopeExtractor before setupAuthorizationForExpress()",
  defaultGuardPriority:
    "set priority in the @Guard() of a guard you pass as a class, and as a property of one you pass as an instance",
};

/** Whether the warning below was printed: it is printed once per process. */
let warnedOfRemoved = false;

/**
 * Name in development the removed options an application in JavaScript, or one
 * with a cast, still sets. Logged like `devWarning()`, without a code: the
 * catalogue has none for it.
 *
 * @param config - What the application passed.
 * @param ownSecurityContext - Whether it bound an `ISecurityContext` itself.
 */
function warnOfRemoved(config: object, ownSecurityContext: boolean): void {
  if (warnedOfRemoved || !devWarningsEnabled()) return;
  const set = Object.entries(REMOVED).filter(
    ([name]) => (config as Record<string, unknown>)[name] !== undefined,
  );
  if (ownSecurityContext) {
    set.push([
      "the ISecurityContext in the container",
      "answer for permissions in the principal's hasPermission(), which is what every guard asks",
    ]);
  }
  if (set.length === 0) return;
  warnedOfRemoved = true;
  new Logger().warn(
    [
      `setupAuthorization() no longer has, and does not read: ${set.map(([name]) => name).join(", ")}.`,
      "  Why: 5.0 removed what had no effect on the guards.",
      "  Fix: remove it. If you need what it stands for:",
      ...set.map(([name, instead]) => `    ${name}: ${instead}.`),
    ].join("\n"),
    "dev-warning",
  );
}

/** Whether the warning below was printed: it is printed once per process. */
let warnedOfHierarchy = false;

/**
 * Say in development that `permissionHierarchy` changes no guard's answer.
 * Logged like `devWarning()`, without a code: the catalogue has none for it.
 */
function warnOfPermissionHierarchy(): void {
  if (warnedOfHierarchy || !devWarningsEnabled()) return;
  warnedOfHierarchy = true;
  new Logger().warn(
    [
      "permissionHierarchy is deprecated and lets nobody in.",
      "  Why: no guard reads it. RequireRoles() and RequirePermissions() ask the principal only.",
      "  Fix: return true for included roles from the principal's isInRole(), and for their permissions from its hasPermission(). Then remove permissionHierarchy, unless your code asks IPermissionHierarchy itself, which still works.",
    ].join("\n"),
    "dev-warning",
  );
}

/**
 * Setup authorization system with optional configuration.
 *
 * @layer public
 * @audience application-developers
 * @concept authorization-setup
 * @difficulty beginner
 *
 * @summary Quick Start
 * Registers all required services and initializes guard registry.
 * Call this in your app's `configureServices()` method.
 *
 * @example
 * ```typescript
 * export class App extends AppExpress {
 *   configureServices(): void {
 *     setupAuthorization(this.container);
 *   }
 * }
 * ```
 *
 * @param container - DI container from your app
 * @param config - Optional authorization configuration
 *
 * @layer internal
 * @audience framework-developers
 *
 * **Internal Architecture**
 *
 * This function:
 * 1. Registers core services (GuardCache, GuardRegistry, GuardExecutor)
 * 2. Registers optional services (PermissionService, PermissionHierarchy)
 * 3. Configures PermissionHierarchy if provided (deprecated: no guard reads it)
 * 4. Initializes guard registry (auto-discovers guards)
 *
 * **Service Registration:**
 * - `IGuardCache`: Singleton scope (shared cache)
 * - `GuardRegistry`: Singleton scope (shared registry)
 * - `GuardExecutor`: Singleton scope (shared executor)
 * - `IPermissionService`: Singleton scope (the tenant's id is an argument)
 * - `IPermissionHierarchy`: Singleton scope (for code that asks it; no guard does)
 *
 * @see {@link AuthorizationConfig} for configuration options
 * @see {@link GuardRegistry} for guard discovery
 *
 * @layer advanced
 * @audience power-users
 *
 * **Advanced Configuration**
 *
 * With your own guard cache, bound before the call:
 * ```typescript
 * this.container.bind<IGuardCache>("IGuardCache").to(MyGuardCache).inSingletonScope();
 * setupAuthorization(this.container);
 * ```
 *
 * @public API
 */
export function setupAuthorization(
  container: interfaces.Container,
  config: AuthorizationConfig = {},
): void {
  warnOfRemoved(config, container.isBound("ISecurityContext"));

  // Register core services
  refuseGuardCacheSubclass(container);
  if (!container.isBound("IGuardCache")) {
    container
      .bind<IGuardCache>("IGuardCache")
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .to(GuardCache as any)
      .inSingletonScope();
  }
  if (!container.isBound(GuardRegistry)) {
    container.bind(GuardRegistry).toSelf().inSingletonScope();
  }
  if (!container.isBound(GuardExecutor)) {
    container.bind(GuardExecutor).toSelf().inSingletonScope();
  }

  // Register optional services (can be overridden by user)
  if (!container.isBound("IPermissionService")) {
    container
      .bind<IPermissionService>("IPermissionService")
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .to(PermissionService as any)
      .inSingletonScope();
  }

  if (!container.isBound("IPermissionHierarchy")) {
    container
      .bind("IPermissionHierarchy")
      .to(PermissionHierarchy)
      .inSingletonScope();
  }

  // Kept for code that asks IPermissionHierarchy itself. No guard does.
  if (config.permissionHierarchy) {
    warnOfPermissionHierarchy();
    const hierarchy = container.get<PermissionHierarchy>(
      "IPermissionHierarchy",
    );
    hierarchy.configure(config.permissionHierarchy);
  }

  // Initialize guard registry (auto-discovers guards)
  const registry = container.get<GuardRegistry>(GuardRegistry);
  registry.initialize();
}
