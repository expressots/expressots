import { injectable } from "../../di/inversify.js";
import { inject } from "../../di/annotation/inject.js";
import { Logger } from "../../provider/logger/logger.provider.js";
import type { IPermissionService } from "./permission-service.interface.js";

/**
 * The default permission service: it knows no permissions. Bind your own
 * `IPermissionService` before setupAuthorization(), which binds this one as a
 * singleton. All tenants share the instance, so the tenant's id is an argument.
 */
@injectable()
export class PermissionService implements IPermissionService {
  private warned = false;

  constructor(@inject(Logger) private logger?: Logger) {}

  /**
   * Get all permissions for a user: none, in a new array for each call.
   * The first call logs that this is not implemented.
   */
  async getPermissions(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    userId: string,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    tenantId?: string,
  ): Promise<Array<string>> {
    if (!this.warned) {
      this.warned = true;
      this.logger?.warn(
        `PermissionService.getPermissions() is not implemented and finds no permissions: bind your own "IPermissionService" before setupAuthorization().`,
        "permission-service",
      );
    }
    return [];
  }

  /**
   * Check if user has specific permission
   */
  async hasPermission(
    userId: string,
    permission: string,
    tenantId?: string,
  ): Promise<boolean> {
    const permissions = await this.getPermissions(userId, tenantId);
    return permissions.includes(permission);
  }
}
