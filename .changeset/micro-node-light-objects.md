---
"@expressots/micro": patch
---

The Node adapter does two to three times less work per request: 66 → 28 µs of CPU for a GET and 96 → 38 µs for a JSON POST, measured on one core, against 24/34 µs for Fastify 5.12 and 24/38 µs for Hono on node-server.

Handlers get a light request that builds a full Fetch `Request` only when code needs one, and a value a handler returns is written without building a `Response`, now with a `Content-Length`. `ctx.body()` reads the body straight from the socket and decodes text from Node's buffers. `globalThis.Request` is replaced once with a subclass that accepts the light request, so `new Request(request)` and `instanceof Request` work as before. Node's `fetch()` does not take the light request as it is: pass `request.clone()`, or `new Request(url, request)`; in development the error says so. `serve(app, { lightweight: false })` keeps a full `Request` per request and changes no global.
