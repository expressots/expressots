---
"@expressots/micro": minor
---

**Changed:** `serve()` from `@expressots/micro/node` handles SIGTERM and SIGINT. The server stops accepting requests, finishes those in progress and the work they gave `waitUntil()`, for up to 10 seconds, then runs the application's `stop()`, which for a v5 application is every provider's `shutdown()`, and ends the process. Before, a signal ended the process at once and `shutdown()` never ran in a container.

- The exit status is 0, or 1 when something was cut off, `stop()` failed, or it took longer than the same time again.
- `serve(app, { shutdown: { timeout: 20_000 } })` changes the time. `serve(app, { shutdown: false })` leaves signals to you: pass it if your code already handles them, since `serve()` ends the process when it has finished.
- `stop()` now also waits for `waitUntil()` work when you close the server yourself.
