/**
 * The permissions of one user at a time. setupAuthorization() binds it with a
 * new instance for each lookup in the container, not one per request.
 *
 * @deprecated Ask `IPermissionService` with the user's id (and the tenant's),
 * or answer from the principal's `hasPermission()`, loaded in your
 * AuthProvider's `getUser()`.
 */
export interface ISecurityContext {
  /**
   * Load the permissions of a user. Nothing in the framework calls it
   * @param userId - User ID
   */
  preload(userId: string): Promise<void>;

  /**
   * Whether the user of the last `preload()` has the permission
   * @param permission - Permission to check
   */
  hasPermission(permission: string): Promise<boolean>;

  /**
   * Add a permission for the user of the last `preload()`, or of the first
   * @param permission - Permission to add
   */
  addPermission(permission: string): void;

  /**
   * All permissions held now
   */
  getPermissions(): Promise<Array<string>>;
}
