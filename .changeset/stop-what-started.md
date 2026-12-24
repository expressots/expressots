---
"@expressots/core": patch
"@expressots/micro": patch
---

v5 preview: `app.stop()` stops what has started, all of it, and once.

- It calls `shutdown()` only on providers the start got past: those whose `bootstrap()` finished, and those without one. Before, a provider whose `bootstrap()` had failed or never ran was shut down too. A `bootstrap()` that fails now has to close what it had opened itself.
- A `shutdown()` that throws no longer keeps the providers after it from stopping. `stop()` goes on and then rejects with `shutdown() failed in Database, Cache.`, the first error as its `cause`.
- Called during the start, it lets the `bootstrap()` that is running end, calls no other, and stops what had started. `start()` then rejects.
- A second call runs no `shutdown()` again.
- Before any start, it calls nothing, and the application does not start any more. `createTestApp()` starts every application it makes, so its cleanup closes what it did.

When `start()` takes longer than `shutdown.timeout` after a signal, `serve()` now logs that `stop()` is called, not that everything was stopped: a `bootstrap()` that hangs keeps `stop()` waiting too, until the same time is up again.
