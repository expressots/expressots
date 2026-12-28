---
"@expressots/micro": patch
---

A server started with `serve()` always ends when it is stopped on Node 24 and 26. Before, `process.exit()` could now and then hang there, because of a problem in Node itself (nodejs/node#64274).
