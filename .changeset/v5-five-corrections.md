---
"@expressots/core": patch
"@expressots/micro": patch
---

Five corrections in the v5 preview (`@expressots/core/next`) and in `@expressots/micro`. The first two can change what your application answers:

- **In production, only a message meant for the client is sent.** That is the message of an `HttpError`, an `AppError`, or an error with a status and `expose: true`, as `http-errors` sets it. Another error with a 4xx `status` or `statusCode`, such as one from an HTTP client, keeps its status, but its message, `details`, `errorCode` and `validationErrors` are no longer sent. It is now logged, as a 500 is. To send a message, throw an `HttpError` or an `AppError`.
- **Every guard a route lists runs.** Only the same object or the same class, listed again, runs once. `describe()` lists them all. `requireAuth()` always gives the same guard, so repeating it still runs it once. An equal `requireRoles("admin")` on the application and on a route now runs twice.
- **Several parameters in one path segment**, as in `/:year-:month-:day`, are matched in a time that grows linearly with the path. What each parameter gets is the same as before.
- **A deferred listener is handed to `waitUntil` with its own request**, and no longer again with every request after it. Listeners deferred by a handler that then throws, or by another deferred listener, are waited for too, and `app.stop()` waits for one deferred outside a request before it calls `shutdown()`. `EventEmitter.pending` is now a `Map`.
- **A validation answer lists at most 100 errors**, for all parts of the request together. With more, `detail` says "More than 100 validation errors".
