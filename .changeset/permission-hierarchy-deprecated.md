---
"@expressots/core": patch
"@expressots/adapter-express": patch
---

`permissionHierarchy` of `setupAuthorization()` and `setupAuthorizationForExpress()` is deprecated: no guard ever read it, so it lets nobody in. In development the application says so once at the start. Which requests are let in does not change.

Have the principal's `isInRole()` return `true` for the roles a role includes, and its `hasPermission()` for their permissions. The `IPermissionHierarchy` service stays, and still answers code that asks it directly.
