---
"@expressots/micro": patch
"@expressots/core": patch
---

A middleware and an interceptor can set a header on every answer. What `next()` gives them now has headers that can be changed, also when the handler returned `Response.redirect()`, `Response.error()` or an answer of `fetch()`: those became a 500 (`TypeError: immutable`). Status, body, `location` and every `set-cookie` stay, and a body is not read. Only an answer whose headers cannot be changed is copied, and only where a middleware or an interceptor gets it.
