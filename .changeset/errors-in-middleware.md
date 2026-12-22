---
"@expressots/micro": minor
"@expressots/core": minor
---

In `micro()`, and so in `createApp()` from `@expressots/core/next`, an error is answered where it is thrown, and `next()` resolves with that response instead of rejecting. Middleware that sets a header or records a status after `await next()` now does so for a 401, 403, 404 and 500 too, not only for what a handler returned.

- **Changed:** a `try` / `catch` around `next()` no longer sees an error. Read the response's status, or answer errors in `app.setErrorHandler()`.
- `cors()` and `secureHeaders()` are now ordinary middleware with no hook of their own: list them first, so that they are around everything.
- When `bootstrap()` fails, a v5 application's 503 goes through its middleware as well.
