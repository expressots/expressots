---
"@expressots/core": patch
"@expressots/adapter-express": patch
---

The options of the v4 interceptors work, or the start says that they do not. No order changes.

- A route may name `LoggingInterceptor` or `PerformanceInterceptor` without `builtIn` in `setupInterceptorsForExpress()`. It is created for the first request, unless the application has bound its own by then. Until now such a route answered 500 (`PerformanceInterceptor`: with a guard) or logged an error.
- New warning EXP4017, once for each class or option, at every start and in `expressots check`:
  - `builtIn.timeout.defaultTimeout` limits no route. Put `new TimeoutInterceptor({ timeout })` on the route.
  - The number in `@Interceptor({ priority })` is not read, and the order differs. Write `priority = 1;` as a field of the class.
  - An interceptor class outside the container gets `undefined` for what it injects. Add `customInterceptors: [X]`, or `@provide(X)`. If the container has the class and cannot create it, the code is that of its error, EXP1001 or EXP1002. `@optional()` says that `undefined` is meant.
- The start says when no interceptor runs because the container cannot create what runs them, such as with a second binding for `Logger` (EXP1013): use `container.rebind(Logger)`. The routes answer as before.
- `defaultTimeout`, `logSlowCalls` and `logAllCalls` are deprecated: they have no effect.
- `builtIn.timeout` no longer logs that `TimeoutInterceptor` could not be resolved.
- The comments of `pipeInterceptors()` and `combineInterceptors()` say that both run by priority.
