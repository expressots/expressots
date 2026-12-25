---
"@expressots/micro": patch
---

Less server CPU per request on Node, with the same bytes sent:

- `serve()` and `toNodeHandler()` give the socket a small answer's head and body in one piece instead of two: with the two changes below 6 to 8% less on Node 22. Newer versions of Node, 24.24 among them, do so themselves. A response whose `end` or `writeHead` was replaced, as compressing middleware does, still gets the body through `end(body)`.
- One request header is read without building the object of all of them, on the versions of Node that leave it unbuilt (24.24 and 26 do).
- A path parameter is decoded only when it holds a `%`, and the search for a route ends where no further literal segment is known. With the change above, a route with a parameter costs about 3% less on Node 24.24 and 5% less on Node 26.
