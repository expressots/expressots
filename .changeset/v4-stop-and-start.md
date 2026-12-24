---
"@expressots/adapter-express": patch
---

A v4 application stops cleanly and starts in the right environment in three more cases:

- `stop()` closes the HTTP server also when `serverShutdown()` or a provider's shutdown fails. Every later step still runs, and `stop()` then rejects with the first error. A signal logs it and ends the process with 1, as before.
- `listen()` without `bootstrap()` takes the environment from `NODE_ENV`, as `getRequestListener()` does. It was always `development`, for `isDevelopment()` and Express's `env` too. The environment `bootstrap()` sets still wins.
- SIGTERM or SIGINT while `getRequestListener()` starts the application, alone or in front of `serve()`, no longer ends the process without the shutdown hooks. The start ends first, for 5 seconds at most, then the hooks run once and the process ends. A second signal ends it at once. `stop()` waits for that start in the same way.
