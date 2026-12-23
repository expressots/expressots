---
"@expressots/core": patch
---

Requests to a v5 application under `createTestApp(app)` come from 127.0.0.1, as they would from the same machine to a real server. `clientAddress(request)` and `ctx.clientAddress` were `undefined` there, and `rateLimit()` warned that it could not tell clients apart. It counts all requests of the test application together, with no warning. v4 test applications do not change.
