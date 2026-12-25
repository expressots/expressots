---
"@expressots/adapter-express": patch
---

A string that a handler returns keeps the content type the handler has set, on every Express 5 version.

- With Express 5.3.0, a type set as a list, as in `res.setHeader("Content-Type", ["text/plain"])`, was replaced by `text/html`. The client now receives the first entry of the list: `text/plain; charset=utf-8`.
- With Express 5.3.0, an empty type was sent as `false`. The client now receives Express's default, `text/html; charset=utf-8`, as with Express 5.2.1.
- This holds for controllers, `micro()`, `createMicroAPI()` and the service proxy.
