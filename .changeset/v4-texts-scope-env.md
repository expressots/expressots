---
"@expressots/core": patch
"@expressots/adapter-express": patch
---

Comments and docs say what v4 does. The one change to code is a message in `@expressots/adapter-express`: the fix of `EXP4001` (port in use) now says to change `PORT` in `.env`, or to set it in the shell when no `.env` file has it. It said to start with another `PORT`, which does nothing while a `.env` file sets it.

- `@scope()` and the scope given to `CreateModule([...], Scope.X)` are marked `@deprecated`: they have no effect on a controller, and `@scope()` does not register a service. Use `@provideSingleton()` for a service, and `configContainer([...], { defaultScope })` for the scope of controllers.
- `defaultScope: Scope.Singleton` shares the fields of controllers and `@provide()` classes between all callers: keep nothing about a request in one.
- `Scope.Request` is one instance per lookup in the container, not per HTTP request: a controller and all it injects share it, a middleware or guard gets its own.
- Provider health and metrics are `this.Provider.checkHealth()` and `this.Provider.collectMetrics()`.
- Up to four `.env` files are loaded, and the last one that sets a variable wins: `.env`, `.env.local`, `.env.{env}.local`, `.env.{env}`. A value in a file also replaces a variable already set in the environment, except `NODE_ENV`.
