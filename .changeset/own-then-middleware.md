---
"@expressots/micro": patch
---

A middleware and the handler set with `setErrorHandler()` may return a promise with its own `then`, as a route handler may: what counts is what that `then` gives. The same holds for `ctx.waitUntil()` on every runtime, and under `serve()` for `start()`, `stop()` and an async `fallback`. A synchronous middleware no longer waits for a promise.
