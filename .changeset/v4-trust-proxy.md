---
"@expressots/adapter-express": patch
"@expressots/core": patch
---

A v4 application behind a proxy says so with `this.setTrustProxy(1)` in `globalConfiguration()` or `configureServices()`: the number of proxies, or all their addresses, as `trustProxy` of v5's `serve()` takes them.

- `req.ip` is then the client's address, the same one v5 gives, so a rate limit counts clients behind one proxy apart. `req.protocol` and `req.hostname` follow the proxy's headers.
- A value that would trust everyone, or is none, is refused with `EXP4006` when the method is called.
- An application that does not call it answers as before.
