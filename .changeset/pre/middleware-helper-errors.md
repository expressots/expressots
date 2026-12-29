---
"@expressots/compat": patch
---

The error of an async middleware is answered now inside `use()`, `when()`, `timeout()` and `MiddlewareProfiler.wrap()` too, and `parallel()` logs it. `when()` and `addConditional()` wait for a condition that returns a promise. A `setHeaders` of `static()` that returns a promise which rejects is logged, and closes that connection only.
