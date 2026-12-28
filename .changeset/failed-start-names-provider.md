---
"@expressots/core": major
"@expressots/micro": major
---

For those who used the v5 preview of 4.6: read `error.cause.code` where you read `error.code` of a provider's failed `bootstrap()` from `serve()`. Returning an error from a handler no longer compiles: throw it.

- `serve()` rejects with EXP4003 when a provider's `bootstrap()` fails: `Db.bootstrap() failed: …`, with a fix. The error that `bootstrap()` threw is its `cause`.
- A `bootstrap()` that waits for something nothing can settle no longer ends the process with 0 and no word: `serve()` names it and the process ends with 1.
- `header()`, `body()` and `withBody()` on a test request say which name to use: `set(name, value)` or `send(value)`.
