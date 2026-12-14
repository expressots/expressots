---
"@expressots/micro": minor
"@expressots/core": minor
---

`serve()` from `@expressots/micro/node` starts an application that has a `start()` method before it listens, and stops one that has `stop()` after the server closes. If `start()` fails, `serve()` rejects and no port is opened; if the port cannot be taken, a started application is stopped again. This is what the v5 API in `@expressots/core/next` will use for providers' `onBootstrap()` and `onShutdown()`.

`@expressots/core` now depends on `@expressots/micro`, which has no dependencies of its own, as the base of the v5 API. The test that keeps micro's problem documents equal to core's moved into core, so micro no longer depends on core in development.
