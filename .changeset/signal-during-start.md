---
"@expressots/micro": patch
---

`serve()` on a signal while the application starts: `stop()` is called as soon as the signal comes, and one `shutdown.timeout` holds for all of it.

- Before, `serve()` waited for `start()` for that time and then gave `stop()` as long again: 20 seconds with a `bootstrap()` that hangs, where `docker stop` waits 10. It now takes 10, or what you set.
- A v5 application no longer runs the remaining `bootstrap()` calls after the signal: the one that runs ends, and what had started is stopped. That is no error, so the status is 0.
- When the time is up, the log names what was too slow (`start()`, `stop()` or the `fallback`) and the status is 1. The `fallback`, a v4 application, is stopped in time also when a `bootstrap()` hangs.
- The `stop()` of an application object of your own may now be called while its `start()` still runs.
