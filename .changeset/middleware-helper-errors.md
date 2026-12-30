---
"@expressots/core": patch
---

The error of an async middleware is answered now inside `use()`, `when()`, `timeout()` and `MiddlewareProfiler.wrap()` too, and `parallel()` logs it. Whatever value the promise rejects with, it is an error; `next("route")` stays what it is in Express. A `setHeaders` of `static()` that returns a promise which rejects is logged, and closes that connection only.

**A condition of `when()` and `addConditional()` that returns a promise now has an effect:** its result decides. The promise itself counted as met, so the middleware always ran.
