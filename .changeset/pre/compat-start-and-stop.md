---
"@expressots/compat": major
"@expressots/adapter-express": major
"@expressots/shared": major
---

How a v4 application starts, stops and protects itself.

**Start**

- The providers' `bootstrap()` runs before the port opens, and `postServerInitialization()` after, so no request meets a provider that is not ready. A provider that calls the application's own address in `bootstrap()` has to do that in `postServerInitialization()`.
- A start that fails in `postServerInitialization()` closes the port. A `bootstrap()` that never settles under `getRequestListener()` ends the process with status 1 and names the provider.
- `bootstrap()` logs environment errors (EXP4008). `listen()` alone follows `NODE_ENV=test`.

**Stop**

- SIGTERM and SIGINT finish the running requests, then run the shutdown hooks: 10 seconds together, or `bootstrap(App, { port, shutdown: { timeout: 30_000 } })`. Requests have 8 of the 10, so a request or a provider that hangs does not keep `serverShutdown()` from running, behind v5's `serve()` neither.
- A second signal ends the process at once.

**Production**

- An error nobody handled answers a problem document, not Express's HTML page. `setErrorHandler()` still wins.
- The banner and all log lines are JSON. `EXPRESSOTS_LOG=text` gives text.

**Interceptors**

- `@Interceptor({ priority })` always counts, unless the instance has a `priority` of its own, and the lowest number runs first. The order on a route with several interceptors can change.
- A route that names an interceptor that cannot run stops the start (EXP4017).
- On a route with a guard, `next.handle()` now settles when the guards and the handler are done, as it did on other routes. So `TimeoutInterceptor` answers 408 there too, and measured times are real. A header set after `next.handle()` is too late.
- An error after an interceptor has answered, such as a guard's refusal after a 408, no longer closes the keep-alive connection.

**Protections**

- `security` in the overrides of `applyPreset()` is merged with the preset's. EXP4010 is no longer raised.
- `security()` also looks for `helmet`, `cors` and `express-rate-limit` from the entry file.

**Removed, as announced:** `setEngine()` (use `this.Middleware.render()`), the `AppFactory` tombstone, `logSlowCalls`, `logAllCalls` and `builtIn.timeout.defaultTimeout`, which had no effect.

`initializePathResolution()` says when it has no effect, in an ES module application, and gives the `imports` for `package.json`.
