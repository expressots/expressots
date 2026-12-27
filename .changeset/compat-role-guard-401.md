---
"@expressots/compat": major
---

The framework's guards answer a caller that is not authenticated with 401, `WWW-Authenticate: Bearer` and `Cache-Control: no-store`, where 4.x answered 403: `@RequireRoles()` and `RoleGuard`, `RequirePermission()` and `PermissionGuard`, `RequireResourceOwner()` and `ResourceOwnerGuard`, `RequirePolicy()` and `AttributeBasedGuard`. A caller that is authenticated and refused gets 403, as before, and a caller that the guard allows still passes. No answer names the role or the permission; the log does. A client that signs in again on 401 now does so on these routes too.
