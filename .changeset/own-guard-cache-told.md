---
"@expressots/core": patch
---

An own guard cache is told when a request ends. An application that binds its own `IGuardCache` gets `clearScope(scope)` once for each request it was given a scope for, when the response of that request closes: answered, refused, failed, or left by the caller. After that the scope is not used again, so a guard that ends later stores nothing.

A scope is one request's alone, an opaque string, as the comments of `IGuardCache` now say. An error in `clearScope()` is logged with the name of the cache's class and changes no answer. A cache that lets its entries expire by itself keeps working. Nothing changes for the built-in cache.
