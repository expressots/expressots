---
"@expressots/core": patch
---

The requests to a v4 application of `createTestApp()` come from one client address, so a rate limit in a test counts them together on every machine.

`localhost` is `::1` and `127.0.0.1`, and Node chooses for each connection: on a busy machine a test could get 200, 200, 200 in place of 200, 200, 429. Every request to `baseUrl` now has the address of the first one, in `req.ip` and `req.socket.remoteAddress`, whichever client sends it, a WebSocket too. The base URL, `req.hostname` and the `Host` header stay `localhost`. A request whose URL names `127.0.0.1` or `[::1]` keeps that address.
