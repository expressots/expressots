---
"@expressots/core": major
---

For those who used the v5 preview of 4.6: tests that forgot `.execute()` after an expectation now fail. `cleanup()` of `createTestApp()` from `@expressots/core/testing` throws EXP1015 when a request has expectations and was never sent, because `.execute()` is missing. It names each request with its method, path and line, after it has cleaned up everything.

`cleanup()` puts back `NODE_ENV` and the variables of `env` in whatever order test applications close. Closing the first one first left the test's values in `process.env`.
