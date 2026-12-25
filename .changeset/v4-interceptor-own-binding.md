---
"@expressots/core": patch
"@expressots/adapter-express": patch
---

An application's own binding of a v4 interceptor is the one that runs, and EXP4017 appears only when it is true.

- `bind()` and `rebind()` made after `setupInterceptorsForExpress()`, also in `postServerInitialization()`, replace a class named in `builtIn` or `customInterceptors`, up to the first request that runs it. One with a condition, such as `whenTargetNamed()`, counts only where the condition does. Until now they had no effect, without a word. If you have such a binding, it now runs. `rebind()` also replaces an earlier binding of your own. A second `bind()` beside your own is still not used, and the start now says so (EXP1013) and what runs instead.
- The start looks for EXP4017 after `postServerInitialization()`, so a class bound there is no longer named. When that method has not ended after 10 seconds, it looks then. `expressots check` does not run that method, and says so in the finding.
- A priority that `container.onActivation()` or a property with `@inject()` may set no longer counts as missing.
- The examples of `PerformanceInterceptor` and `PerformanceInterceptorService` show the call they need, `setupInterceptorsForExpress()`.
