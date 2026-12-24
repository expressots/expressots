---
"@expressots/micro": patch
---

Starting and serving an application on Node:

- `serve()` opens no port in a check run (`EXPRESSOTS_CHECK=1`). `expressots check` runs the `main.ts` of a project on v4 and v5, and one that calls `getRequestListener()` only under a condition opened the port and ran until the check's time was up. `serve()` now says that it started nothing and returns a server that does not listen, so the check ends at once.
- SIGTERM and SIGINT are handled from before the application's `start()`, so a signal during a provider's `bootstrap()` no longer ends the process without `shutdown()`. `serve()` waits for the start, for up to `shutdown.timeout`, stops the application and the `fallback`, and ends the process as it does later. It opens no port after the signal. A second signal during the start ends the process at once.
