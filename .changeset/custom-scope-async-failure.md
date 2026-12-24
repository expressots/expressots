---
"@expressots/core": patch
---

An asynchronous binding in a custom scope, such as a class with `@provideInScope(X, "batch")` whose dependency is created asynchronously, is tried again after it failed. Before, the scope kept the failed promise, so every later request got the same error until `clearScope()` ran or the process ended. A singleton does this already.

What succeeds is kept as before, and an attempt made after `clearScope()` stays when an earlier one fails.
