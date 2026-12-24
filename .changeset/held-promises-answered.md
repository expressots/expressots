---
"@expressots/core": patch
"@expressots/micro": patch
---

A body that cannot be read, and an error thrown behind an interceptor, are always answered, also when the application awaits something else first. The promises of `ctx.body()`, of a request's own `json()` and its siblings under `serve()`, and of an interceptor's `next()` can be kept and awaited later. Return or await `next()`: an error of the handler is not seen otherwise.
