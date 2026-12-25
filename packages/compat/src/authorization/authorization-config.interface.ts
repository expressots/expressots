import { Request } from "express";

/**
 * Configuration for authorization system
 */
export interface AuthorizationConfig {
  /**
   * Meant to load the permissions of the caller before the guards run. It has
   * no effect: nothing is loaded, with `true` or with `false`.
   *
   * @deprecated Remove it. Load the permissions in your AuthProvider's
   * `getUser()`, and answer for them in the principal's `hasPermission()`.
   */
  enablePreloading?: boolean;

  /**
   * Meant to turn the caching of guard results on or off. It has no effect:
   * the guard alone decides.
   *
   * @deprecated Remove it. Set `cacheable: true` in the `@Guard()` of a guard
   * you pass as a class. A guard you pass as an instance needs a `cacheable`
   * property.
   */
  enableCaching?: boolean;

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

  /**
   * Meant to read the tenant and the session from the request. It has no
   * effect: neither function is called.
   *
   * @deprecated Remove it. Bind your own `IScopeExtractor` in the container
   * before `setupAuthorizationForExpress()`, which then keeps it.
   */
  scopeExtractors?: {
    /**
     * Custom tenant extractor
     */
    tenant?: (req: Request) => string | undefined;

    /**
     * Custom session extractor
     */
    session?: (req: Request) => string | undefined;
  };

  /**
   * Meant to be the priority of a guard that has none. It has no effect: that
   * priority is always 100.
   *
   * @deprecated Remove it. Set `priority` in the `@Guard()` of a guard you pass
   * as a class. A guard you pass as an instance needs a `priority` property.
   */
  defaultGuardPriority?: number;
}
