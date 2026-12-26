---
"@expressots/micro": patch
---

Five corrections in how `serve()` and `toNodeHandler()` read requests and write answers on Node, with light requests and with full ones. The first two can change what your application answers:

- **Routes and a `fallback` go by the same path.** A request whose `Host` is not a plain host with an optional port, or whose target is neither a path nor `http(s)://` with such a host, is a 400. A target that names its host (`GET http://host/orders`) reaches the fallback as `/orders`. A request without `Host`, as HTTP/1.0 allows, is still served.
- **An answer has as many bytes as its `Content-Length` says.** One with more or fewer, or whose length is no number, is a 500 and logged; where part of it was sent already, the connection is closed. The length of a value's JSON or text is set for you, whatever middleware set. `return fetch(url)` leaves out `Content-Encoding` and `Content-Length` where `fetch()` has unpacked the body, and the headers of the other connection.
- When the client leaves before the answer is there, its body is cancelled, so a file it is read from is closed.
- The 500 for an answer that cannot be sent has `Cache-Control: no-store`, and none of the first answer's headers.
- A body that comes in many small pieces takes little more memory than its bytes, where it took about 200 for each piece.

With `lightweight: false` a request costs less server CPU: a value's text is written, and `ctx.body()` reads, without a stream between.
