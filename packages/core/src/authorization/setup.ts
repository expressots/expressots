import { interfaces } from "../di/inversify.js";
import { GuardRegistry } from "./guard-registry.js";
import { GuardExecutor } from "./guard-executor.js";
import { GuardCache } from "./services/guard-cache.js";
import { SecurityContext } from "./services/security-context.js";
import { PermissionService } from "./services/permission-service.js";
import { PermissionHierarchy } from "./services/permission-hierarchy.js";
import { devWarningsEnabled } from "../diagnostics/dev-warning.js";
import { Logger } from "../provider/logger/logger.provider.js";
import type { AuthorizationConfig } from "./authorization-config.interface.js";
import type { IGuardCache } from "./services/guard-cache.interface.js";
import type { ISecurityContext } from "./services/security-context.interface.js";
import type { IPermissionService } from "./services/permission-service.interface.js";

/**
 * Default authorization configuration
 */
export const defaultAuthorizationConfig: AuthorizationConfig = {
  enablePreloading: true,
  enableCaching: true,
  defaultGuardPriority: 100,
};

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
 *     setupAuthorization(this.container, {
 *       enablePreloading: true,
 *       enableCaching: true,
 *     });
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
 * 1. Registers core services (GuardCache, SecurityContext, GuardRegistry, GuardExecutor)
 * 2. Registers optional services (PermissionService, PermissionHierarchy)
 * 3. Configures PermissionHierarchy if provided (deprecated: no guard reads it)
 * 4. Initializes guard registry (auto-discovers guards)
 *
 * **Service Registration:**
 * - `IGuardCache`: Singleton scope (shared cache)
 * - `ISecurityContext`: Request scope (per-request context)
 * - `GuardRegistry`: Singleton scope (shared registry)
 * - `GuardExecutor`: Singleton scope (shared executor)
 * - `IPermissionService`: Tenant scope (per-tenant permissions)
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
 * With custom scope extractors:
 * ```typescript
 * setupAuthorization(this.container, {
 *   scopeExtractors: {
 *     tenant: (req) => req.headers["x-tenant-id"],
 *     session: (req) => req.session?.id
 *   }
 * });
 * ```
 *
 * @public API
 */
export function setupAuthorization(
  container: interfaces.Container,
  config: AuthorizationConfig = {},
): void {
  const finalConfig = { ...defaultAuthorizationConfig, ...config };

  // Register core services
  if (!container.isBound("IGuardCache")) {
    container
      .bind<IGuardCache>("IGuardCache")
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .to(GuardCache as any)
      .inSingletonScope();
  }
  if (!container.isBound("ISecurityContext")) {
    container
      .bind<ISecurityContext>("ISecurityContext")
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .to(SecurityContext as any)
      .inRequestScope();
  }
  if (!container.isBound(GuardRegistry)) {
    container.bind(GuardRegistry).toSelf().inSingletonScope();
  }
  if (!container.isBound(GuardExecutor)) {
    container.bind(GuardExecutor).toSelf().inSingletonScope();
  }

  // Register optional services (can be overridden by user)
  if (!container.isBound("IPermissionService")) {
    // Bind with custom scope - inScope() returns BindingWhenOnSyntax which is chainable
    (
      container
        .bind<IPermissionService>("IPermissionService")
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .to(PermissionService as any) as unknown as {
        inScope: (s: string) => void;
      }
    ).inScope("tenant");
  }

  if (!container.isBound("IPermissionHierarchy")) {
    container
      .bind("IPermissionHierarchy")
      .to(PermissionHierarchy)
      .inSingletonScope();
  }

  // Kept for code that asks IPermissionHierarchy itself. No guard does.
  if (finalConfig.permissionHierarchy) {
    warnOfPermissionHierarchy();
    const hierarchy = container.get<PermissionHierarchy>(
      "IPermissionHierarchy",
    );
    hierarchy.configure(finalConfig.permissionHierarchy);
  }

  // Initialize guard registry (auto-discovers guards)
  const registry = container.get<GuardRegistry>(GuardRegistry);
  registry.initialize();
}
