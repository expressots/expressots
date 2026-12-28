---
"@expressots/core": patch
"@expressots/micro": patch
---

A start that fails names the provider, and the compiler refuses a returned error.

- `serve()` rejects with EXP4003 when a provider's `bootstrap()` fails: `Db.bootstrap() failed: …`, with a fix. The error that `bootstrap()` threw is its `cause`, so code that read `error.code` of it now reads `error.cause.code`.
- A `bootstrap()` that waits for something nothing can settle no longer ends the process with 0 and no word: `serve()` names it and the process ends with 1.
- A route handler that returns an error, as in `return new AppError("no", 404)`, does not compile: it was sent as a normal answer with 200. Throw it.
- `header()`, `body()` and `withBody()` on a test request say which name to use: `set(name, value)` or `send(value)`.
