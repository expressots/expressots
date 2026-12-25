---
"@expressots/micro": patch
---

On Node, `serve()` and `toNodeHandler()` give the socket a small answer's head and body in one piece instead of two: 5 to 6% less server CPU per request on a plain, a guarded and a validated route. The bytes are the same. A response whose `end` or `writeHead` was replaced, as compressing middleware does, still gets the body through `end(body)`.
