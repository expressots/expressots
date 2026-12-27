import { Guard } from "../guard-decorators.js";
import { injectable } from "../../di/inversify.js";
import type { IGuard, GuardContext } from "../guard.interface.js";
import { GuardResult } from "../guard.interface.js";
import { refuse } from "../refuse.js";
import { AppError } from "../../error/app-error.js";

/**
 * Guard that requires specific roles
 * Checks if principal has any of the required roles. A caller without one gets
 * 403, and 401 when it is not authenticated. The log names the roles.
 *
 * @example
 * ```typescript
 * @controller("/api/admin")
 * export class AdminController {
 *   @Get("/users")
 *   @UseGuards(RequireRole("admin"))
 *   getUsers() {}
 * }
 * ```
 * Note: Guards are instantiated dynamically by GuardRegistry, not via DI
 */
@Guard({ priority: 10, cacheable: true })
@injectable()
export class RoleGuard implements IGuard {
  constructor(private roles: Array<string>) {
    if (!roles || roles.length === 0) {
      throw new Error("RoleGuard requires at least one role");
    }
  }

  async canActivate(context: GuardContext): Promise<GuardResult> {
    // Check if user has any of the required roles
    const roleChecks = await Promise.all(
      this.roles.map((role) => context.principal.isInRole(role)),
    );

    const hasRole = roleChecks.some(Boolean);

    if (!hasRole) {
      const refusal = refuse(
        context,
        "RoleGuard",
        `requires one of: ${this.roles.join(", ")}`,
      );
      return (await context.principal.isAuthenticated())
        ? refusal
        : GuardResult.deny(AppError.unauthorized("Authentication required"));
    }

    return GuardResult.allow();
  }

  cacheKey(context: GuardContext): string {
    const details = context.principal.details as
      { id?: string } | null | undefined;
    return `role:${this.roles.join(",")}:${details?.id || "anonymous"}`;
  }
}

/**
 * Factory function for convenience
 * @param roles - Roles to require
 */
export const RequireRole = (...roles: Array<string>): RoleGuard =>
  new RoleGuard(roles);
