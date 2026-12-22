---
"@expressots/micro": minor
"@expressots/core": minor
---

Logs for production, in `micro()` and in `createApp()` from `@expressots/core/next`.

- **One line of JSON for each entry in production**, so a log collector keeps a stack together: unexpected errors, a failed `bootstrap()`, failed listeners and `waitUntil()` work, warnings, and the start and stop of `serve()`. The fields are `time`, `level`, `severity`, `message`, `error` (`name`, `message`, `stack`, `cause`), `method` and `path`. In development it is text, as before; its prefix is now `[expressots]` everywhere. An application that prints its own "Listening on" can do so in development only.
- **`requestLog()`** from `@expressots/micro/middleware` writes a line for each answered request: method, path, status, duration and the client's address, which `requestLog({ clientAddress: false })` leaves out. Put it first in the list. It is off unless listed.
- **No log prints a query string any more**, where tokens travel: "Could not answer" did. A path cannot break a line or send control characters to a terminal.
- **An error that cannot be read**, or whose `details` are not JSON, is answered with 500 and logged. It made the handler reject before.
