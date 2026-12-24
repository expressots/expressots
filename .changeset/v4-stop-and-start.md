---
"@expressots/adapter-express": patch
---

A v4 application stops cleanly and starts in the right environment in three more cases:

- `stop()` closes the HTTP server also when `serverShutdown()` or a provider's shutdown fails. Every later step still runs. A provider's error is logged, as before; with one from `serverShutdown()`, `stop()` then rejects. A signal logs it and ends the process with 1, as before.
- `listen()` without `bootstrap()` takes the environment from `NODE_ENV`, for `isDevelopment()` and Express's `env` too. The environment `bootstrap()` sets still wins.
  - With `staging` or another name of your own, such a `listen()` no longer ends the process that holds its port: it fails with `EXP4001`.
  - `NODE_ENV=test` is not followed yet: such an application, and one started by `createTestApp()`, stays in `development` until 5.0.
- SIGTERM or SIGINT while `getRequestListener()` starts the application, alone or in front of `serve()`, no longer ends the process without the shutdown hooks. The start ends first, for 5 seconds at most, then the hooks run once and the process ends. A second signal ends it at once. A signal your own code listens for is left to that code, as before.

The warning about a shutdown that takes too long no longer recommends `setShutdownTimeout`, which does not exist.
