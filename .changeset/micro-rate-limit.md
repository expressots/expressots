---
"@expressots/micro": minor
---

A rate limit and the client's address on Node, for `micro()` and for `createApp()` in `@expressots/core/next`.

- **`rateLimit({ windowMs, max })`** from `@expressots/micro/node` answers a client past its limit with 429, `Retry-After` and `Cache-Control: no-store`, before guards and the handler run. It is 100 requests a minute when given nothing. Put it on the routes that need it: `app.post("/sign-in", rateLimit(), signIn)`, or `middleware: [rateLimit()]` on a v5 route. It counts in memory, in each process alone, with a ceiling on that memory; an IPv6 client is counted by its /64.
- **`ctx.clientAddress`** is the socket's address, and `clientAddress(request)` gives it where there is only the request, as in a v5 handler or guard. It is `undefined` where the runtime gives none, as on Workers.
- **`serve(app, { trustProxy })`**, also on `toNodeHandler()`, reads the address from `X-Forwarded-For` behind the number of proxies, or the addresses, you name. It is off by default: the header is ignored, and a request that has one is reported once in the log. A setting that would trust everyone stops the start with EXP4006.
