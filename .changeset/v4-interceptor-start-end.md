---
"@expressots/core": patch
"@expressots/adapter-express": patch
---

`PerformanceInterceptor` records in the application's own `PerformanceInterceptorService`, also when that is bound after `setupInterceptorsForExpress()`: with `bind()` or `rebind()`, up to the first request that runs the interceptor. The metrics of the new service stayed empty after `rebind()`, and `bind()` made it ambiguous (EXP1013). A subclass of `PerformanceInterceptor` that the setup creates keeps the service it was created with, as before.

The warning EXP4017 about interceptors no longer comes after a start that failed or was stopped. A process that ends because nothing is left to do, while `postServerInitialization()` still waits, now gives it before it ends.

When `listen()` cannot open its port, for example because another process took it a moment before, the start now ends there: `postServerInitialization()` and the providers' `bootstrap()` no longer run, no banner is printed and no signal handlers are added. `listen()` rejects as before.
