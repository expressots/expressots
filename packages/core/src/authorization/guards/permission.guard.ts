import { Guard } from "../guard-decorators.js";
import { injectable } from "../../di/inversify.js";
import { inject } from "../../di/annotation/inject.js";
import type { IGuard, GuardContext } from "../guard.interface.js";
import { GuardResult } from "../guard.interface.js";
import { refuse } from "../refuse.js";
import type { ISecurityContext } from "../services/security-context.interface.js";

/**
 * Guard that requires a specific permission. It asks the principal's
 * `hasPermission()`, which your AuthProvider's `getUser()` returns.
 *
 * @example
 * ```typescript
 * @controller("/api/documents")
 * export class DocumentController {
 *   @Get("/")
 *   @UseGuards(PermissionGuard("documents:read"))
 *   listDocuments() {}
 * }
 * ```
*/
@Guard({ priority: 20, cacheable: true })
@injectable()
export class PermissionGuard implements IGuard {
  constructor(private permission: string) {
    if (!permission) {
      throw new Error("PermissionGuard requires a permission string");
    }
  }

  /**
   * Not set in a guard made with `new`, as `RequirePermission()`,
   * `@RequirePermissions()` and GuardRegistry make it. Only a subclass bound in
   * the container gets one. GuardRegistry keeps that guard for all requests,
   * and the framework loads nothing into its SecurityContext: it refuses
   * everybody until your code adds permissions there.
   */
  @inject("ISecurityContext")
  private securityContext?: ISecurityContext;

  async canActivate(context: GuardContext): Promise<GuardResult> {
    // Only in a guard the container made: see securityContext
    if (this.securityContext) {
      const hasPermission = await this.securityContext.hasPermission(
        this.permission,
      );
      if (!hasPermission) {
        return refuse(
          context,
          "PermissionGuard",
          `missing permission: ${this.permission}`,
        );
      }
      return GuardResult.allow();
    }

    // Every other guard asks the principal
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const principal = context.principal as any;
    if (typeof principal.hasPermission === "function") {
      const hasPermission = await principal.hasPermission(this.permission);
      if (!hasPermission) {
        return refuse(
          context,
          "PermissionGuard",
          `missing permission: ${this.permission}`,
        );
      }
      return GuardResult.allow();
    }

    // No permission checking available
    return refuse(
      context,
      "PermissionGuard",
      `cannot check ${this.permission}: the principal has no hasPermission(). Add it to what your AuthProvider's getUser() returns`,
      "error",
    );
  }

  cacheKey(context: GuardContext): string {
    const details = context.principal.details as
      { id?: string } | null | undefined;
    return `permission:${this.permission}:${details?.id || "anonymous"}`;
  }
}

/**
 * Factory function for convenience
 * @param permission - Permission to require
 */
export const RequirePermission = (permission: string): PermissionGuard =>
  new PermissionGuard(permission);
