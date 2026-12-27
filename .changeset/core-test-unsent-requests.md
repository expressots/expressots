---
"@expressots/core": patch
---

A test that checks nothing fails. `cleanup()` of `createTestApp()` from `@expressots/core/testing` throws EXP1015 when a request has expectations and was never sent, because `.execute()` is missing. It names each request with its method, path and line, after it has cleaned up everything. Such a test passed before.

`cleanup()` puts back `NODE_ENV` and the variables of `env` in whatever order test applications close. Closing the first one first left the test's values in `process.env`.
