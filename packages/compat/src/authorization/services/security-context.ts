import { injectable } from "../../di/inversify.js";
import { inject } from "../../di/annotation/inject.js";
import { devWarningsEnabled } from "../../diagnostics/dev-warning.js";
import { Logger } from "../../provider/logger/logger.provider.js";
import type { ISecurityContext } from "./security-context.interface.js";
import type { IPermissionService } from "./permission-service.interface.js";

/** Whether the warning below was printed: it is printed once per process. */
let warnedOfSecondUser = false;

/**
 * Say in development that one instance was asked for a second user.
 * Logged like `devWarning()`, without a code: the catalogue has none for it.
 */
function warnOfSecondUser(): void {
  if (warnedOfSecondUser || !devWarningsEnabled()) return;
  warnedOfSecondUser = true;
  new Logger().warn(
    [
      "One SecurityContext was asked to preload() a second user. It dropped what it held and loads again.",
      "  Why: several requests share this instance, and requests overlap. It answers only for the user of the last preload().",
      "  Fix: ask your IPermissionService with the user's id (and the tenant's), or answer from the principal's hasPermission(), loaded in your AuthProvider's getUser().",
    ].join("\n"),
    "dev-warning",
  );
}

/**
 * The permissions of one user at a time: those of the last `preload()`, and
 * those added since. setupAuthorization() binds it with a new instance for
 * each lookup in the container, so whoever looks one up fills it. No route or
 * guard of the framework does.
 *
 * @deprecated Ask `IPermissionService` with the user's id (and the tenant's),
 * or answer from the principal's `hasPermission()`, loaded in your
 * AuthProvider's `getUser()`.
 */
@injectable()
export class SecurityContext implements ISecurityContext {
  private permissions = new Set<string>();
  private roles = new Set<string>();
  private loaded = false;
  private userId?: string;
  /** How many users it was asked for in turn. A load belongs to one turn. */
  private turn = 0;

  constructor(
    @inject("IPermissionService")
    private permissionService?: IPermissionService,
    @inject(Logger) private logger?: Logger,
  ) {}

  /**
   * Load the permissions of a user, once. Asked for another user, it drops
   * what it holds, added permissions too, and loads again.
   */
  async preload(userId: string): Promise<void> {
    if (this.turn === 0 || userId !== this.userId) {
      if (this.turn > 0) {
        this.permissions.clear();
        this.roles.clear();
        this.loaded = false;
        warnOfSecondUser();
      }
      this.userId = userId;
      this.turn++;
    }
    if (this.loaded) {
      return;
    }

    const turn = this.turn;
    try {
      if (this.permissionService) {
        const permissions = await this.permissionService.getPermissions(userId);
        // Another user's turn began while this one loaded.
        if (turn !== this.turn) return;
        permissions.forEach((p) => this.permissions.add(p));
      }
      this.loaded = true;
    } catch (error) {
      this.logger?.error(
        `Failed to preload permissions for user ${userId}: ${error}`,
        "security-context",
      );
    }
  }

  /**
   * Whether the user of the last `preload()` has the permission
   */
  async hasPermission(permission: string): Promise<boolean> {
    return this.permissions.has(permission);
  }

  /**
   * Add a permission, held until `preload()` is asked for another user
   */
  addPermission(permission: string): void {
    this.permissions.add(permission);
  }

  /**
   * All permissions held now
   */
  async getPermissions(): Promise<Array<string>> {
    return Array.from(this.permissions);
  }
}
