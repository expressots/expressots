---
"@expressots/micro": patch
"@expressots/core": patch
---

- `@expressots/micro`: on Node, `ctx.body()`, `request.text()` and `request.body` reject when the client closed the connection before the body was read, so that the code after them runs, and a body that comes in small pieces is kept without the runtime's buffers.
- `@expressots/core`, v5 preview: in the answer to a failed validation, an error's `field` is cut to 200 characters and its `message` to 500.
