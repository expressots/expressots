---
"@expressots/adapter-express": patch
---

`PermissionPreloaderMiddleware` is deprecated: it does nothing. Ask `IPermissionService` with the user's id (and the tenant's), or answer from the principal's `hasPermission()`, loaded in your AuthProvider's `getUser()`.
