---
"@expressots/core": patch
"@expressots/adapter-express": patch
---

A response that fails halfway is ended, and every thrown value is an error. No application has to change.

- With exception filters on, a handler, stream or interceptor that fails after part of the answer is out no longer leaves the connection open. The filters are asked first, as before, then the connection is closed, as it is without filters. The same goes for a filter that begins an answer and throws, or calls `context.next()`.
- With filters on, an answer that is still being sent is not cut off: one a filter streams, or one a handler goes on with after `TimeoutInterceptor` gave up. It is ended once nothing has been sent for a minute.
- `throw undefined`, `throw null`, `throw "route"` and `throw "router"` in a handler, an interceptor or a middleware class are the 500 of any unexpected error, in `micro()` too. They were a 404, or went on to the route. `next("route")` still goes on to the next route.
- A middleware in `when()` or `unless()` that rejects is answered as an error.
