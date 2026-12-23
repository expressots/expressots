---
"@expressots/core": patch
"@expressots/micro": patch
---

A request on Node costs less of the server's time, with `micro()` and with `@expressots/core/next`. The answers, the refusals and the API are as they were.

- The URL is parsed only when the parser would change something in the target or the `Host`, or when code asks for more than `href`, `pathname` and `search`. Everything else goes through the parser as before, and a malformed one is still a 400.
- `request.headers.get()` reads what Node parsed. A `Headers` is built when code iterates over the headers or changes them.
- Where the authenticator, the guards and the handler answer without a promise, the adapter writes the answer at once. `app.handler` still returns a promise.
