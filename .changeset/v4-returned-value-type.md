---
"@expressots/adapter-express": patch
---

What a handler returns keeps the content type the handler has set, on every Express 5 version.

- **A type set as a list,** as in `res.setHeader("Content-Type", ["application/problem+json"])`: with Express 5.3.0 it was replaced by `text/html`. The client now receives the first entry of the list, with `; charset=utf-8`, and with `Vary: Accept-Encoding` where answers are compressed, as for a type set as text.
- **An empty type or an empty list:** the client now receives Express's default for the value, such as `application/json; charset=utf-8` for an object and `text/html; charset=utf-8` for a string.
- This holds for every value a handler returns, in controllers, `@Render()` views, `micro()`, `createMicroAPI()` and the service proxy.
