---
"@expressots/micro": patch
---

`serve()`: `ctx.waitUntil()` takes a promise with its own `then`, and waits for it before the application stops.
