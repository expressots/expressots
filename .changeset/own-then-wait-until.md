---
"@expressots/micro": patch
---

A handler may return a promise with its own `then`: the answer is what that `then` gives. And under `serve()`, `ctx.waitUntil()` takes such a promise, and waits for it before the application stops.
