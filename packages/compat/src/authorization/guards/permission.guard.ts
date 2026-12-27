import { Guard } from "../guard-decorators.js";
import { injectable } from "../../di/inversify.js";
import type { IGuard, GuardContext } from "../guard.interface.js";
import { GuardResult } from "../guard.interface.js";
import { refuse } from "../refuse.js";

/**
 * Guard that requires a specific permission. It asks the principal's
 * `hasPermission()`, which your AuthProvider's `getUser()` returns. A caller
 * without the permission gets 403, and 401 when it is not authenticated.
 *
 * @example
 * ```typescript
 * @controller("/api/documents")
 * export class DocumentController {
 *   @Get("/")
 *   @UseGuards(RequirePermission("documents:read"))
 *   listDocuments() {}
 * }
 * ```
 */
@Guard({ priority: 20, cacheable: true })
@injectable()
export class PermissionGuard implements IGuard {
  constructor(permission: string);
  // The default keeps the parameter out of `length`, which the container reads
  // as what it has to fill: a subclass bound there gives it to super() itself.
  constructor(private permission = "") {
    if (!permission) {
      throw new Error("PermissionGuard requires a permission string");
    }
  }

  async canActivate(context: GuardContext): Promise<GuardResult> {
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
