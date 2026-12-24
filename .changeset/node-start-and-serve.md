---
"@expressots/micro": patch
---

Starting and serving an application on Node:

- `serve()` opens no port in a check run (`EXPRESSOTS_CHECK=1`). `expressots check` runs the `main.ts` of a project on v4 and v5, and one that calls `getRequestListener()` only under a condition opened the port and ran until the check's time was up. `serve()` now says that it started nothing and returns a server that does not listen, so the check ends at once.
- SIGTERM and SIGINT are handled from before the application's `start()`, so a signal during a provider's `bootstrap()` no longer ends the process without `shutdown()`. `serve()` calls `stop()` at once, and has `shutdown.timeout` for everything: what still starts, the application's `stop()` and the `fallback`. It then ends the process as it does later. It opens no port after the signal. A second signal during the start ends the process at once.
- With `serve(app, { fallback: await v4.getRequestListener() })`, Studio records the requests the v4 application answers too: no agent did. What any other fallback answers is still not recorded, as it may have an agent of its own.
