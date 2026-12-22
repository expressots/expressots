---
"@expressots/micro": patch
---

On Node, middleware that reads or sets response headers no longer makes the adapter build a Fetch `Response`: `response.headers` of a handler's plain value has its own `get`, `has`, `set`, `append`, `delete` and `getSetCookie`. A route with one middleware setting one header went from 46 to 27 µs of CPU per request on Node 24, and one setting five from 51 to 30 µs.

The object passes for `Headers` and behaves as it does: the same names and values are refused, each cookie stays its own `Set-Cookie`, and one kept in a variable stays live. Iteration, `clone()` and anything else still build the real object. Such an answer is now sent with a `Content-Length`, always the body's own, instead of chunked.
