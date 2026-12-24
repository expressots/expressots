---
"@expressots/core": patch
"@expressots/adapter-express": patch
---

The comments your editor shows for interceptors say what an interceptor does on a route. Nothing changes at run time.

- An interceptor runs before the guards and the handler. The route sends its own answer, so `await next.handle()` gives `undefined` and what the interceptor returns is not sent.
- Errors of the handler go to the exception filters, not to a `catch` around `next.handle()`.
- On a route with a guard, `next.handle()` returns before the guard has decided. `TimeoutInterceptor` and `PerformanceInterceptor` therefore work on routes without one. To measure any route, use `response.once("finish", …)`.
- `setupInterceptorsForExpress()` says what each `builtIn` option does. For a timeout, put `new TimeoutInterceptor({ timeout })` on the route.
