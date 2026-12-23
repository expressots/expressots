---
"@expressots/adapter-express": patch
"@expressots/core": patch
---

Security: a route that declares a guard is never served without it. When a route or controller uses `@UseGuards`, `@RequireRoles`, `@RequirePermissions`, `@RequireAuthentication` or `@RequireOwnership` and authorization is not set up, the application now refuses to start with `EXP4004`, naming the routes and the call to add: `setupAuthorizationForExpress()` in `configureServices()`. A guard's decision is now always taken for the request and the guard it belongs to, and `@RequirePermissions()` with no permission is an error.
