---
"@expressots/core": patch
---

`SecurityContext` loads again when it is asked for another user, and `SecurityContext` and `ISecurityContext` are deprecated.

- `preload(userId)` for another user first drops what the instance holds, permissions added with `addPermission()` too, then loads. A load that ends after another user's began adds nothing. With one user per instance nothing changes.
- In development a warning says, once, that an instance was asked for a second user, and what to use instead.
- Instead of `SecurityContext`, ask `IPermissionService` with the user's id (and the tenant's), or answer from the principal's `hasPermission()`, loaded in your AuthProvider's `getUser()`.
