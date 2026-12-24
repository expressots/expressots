---
"@expressots/core": patch
"@expressots/adapter-express": patch
---

The start names a protection that is missing. When an application asks for one and does not have it, its log says so at every start and in every environment, production included, with a code, the reason and the fix. Every application still starts, and what is applied does not change.

- `EXP4011`: `security()` or a preset asks for `helmet`, `cors` or `express-rate-limit`, and the package is not installed. The warning has the `npm install` command. It replaces the line "helmet not installed", which only development showed.
- `EXP4012`: the `csrf` option of `security()` does nothing. It is deprecated: add a CSRF package with `this.Middleware.addMiddleware()`, or set cookies with `SameSite` and check the `Origin` header.
- `EXP4010`, for the overrides of a preset that drop its rate limit, is logged in every environment too.
- `EXP4013`: a class is registered with a custom scope, as in `@provideInScope(X, "tenant")`. It has one instance for the whole application, and the warning names every such class. Controllers are not among them: they are new for each request. `provideInScope` is deprecated and its documentation says so: use `@provideSingleton()`, and pass a tenant's or user's id in each call.
- Each is logged once per start, at `WARN`, and `expressots check --json` lists it under `warnings`. In tests it is logged once per process. `EXPRESSOTS_DEV_WARNINGS=off` does not turn these four off: fix the cause, or write `headers: false`, `cors: false` or `rateLimit: false` if it is meant.
- `startupWarning()` is exported beside `devWarning()`, for a warning that belongs in every environment.
- `setupAuthorization()` binds its default `IPermissionService` as a singleton. It was one instance before too.
