/**
 * Configuration for authorization system
 */
export interface AuthorizationConfig {
  /**
   * Roles that include other roles. No guard reads it: `RequireRoles()` and
   * `RequirePermissions()` decide the same with it and without it.
   *
   * It only configures the `IPermissionHierarchy` service, which still
   * answers code that asks it directly.
   *
   * @deprecated It lets nobody in. Have the principal's `isInRole()` (for
   * `RequireRoles()`) and `hasPermission()` (for `RequirePermissions()`)
   * return `true` for what a role includes.
   */
  permissionHierarchy?: Record<string, Array<string>>;
}
