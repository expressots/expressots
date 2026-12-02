---
"@expressots/core": minor
"@expressots/adapter-express": minor
---

One shape for an error response: an RFC 9457 problem document.

A failed request was answered in three shapes, depending on what caught the
error: Express's HTML page, `{ code, error }` from the built-in handler, and a
problem document for a few specific failures.

**Opt in for every environment.** `setErrorHandler` takes a new option:

```ts
this.Middleware.setErrorHandler({ problemJson: true });
```

With it, an error a handler throws, an error no exception filter handled, a
request for a missing route and a request that fails validation are all sent as
`application/problem+json`:

```json
{
  "type": "https://doc.expresso-ts.com/docs/errors/not-found",
  "title": "Not Found",
  "status": 404,
  "detail": "User 42 not found",
  "instance": "/users/42",
  "code": 404,
  "error": "User 42 not found"
}
```

- `code` and `error` are the two members of the response the built-in handler
  sent before, kept so a client that reads them keeps working. The media type
  is what changes, which is why this is opt-in.
- An unexpected error is answered with 500 and logged through the framework's
  logger. Its message is sent as `detail` outside production only; in
  production `detail` is a fixed sentence.
- A malformed request body is answered with 400, not 500: an error from
  middleware keeps the status it carries.
- Without the option, `setErrorHandler()` answers exactly as before.

**A default that changes outside production.** An application that registers no
error handler answered an uncaught error with Express's HTML page, stack trace
included. Outside production it now answers with a problem document that
carries the same information as data: the error's message in `detail` and its
stack trace in `stack`. The error is logged through the framework's logger, so
it follows the log format, `EXPRESSOTS_LOG=json` included. A development
warning (`EXP2002`) says once that production does not behave this way.

A missing route outside production was already answered with a problem-shaped
body; it is now sent as `application/problem+json` instead of
`application/json`.

**Production is unchanged** for an application that registers no error handler:
Express's page, as before. That default changes in 5.0.0.

**Codes.** Problem documents for failures the framework detects carry an
`errorCode`: `EXP2002` (unhandled error), `EXP2003` (route not found),
`EXP2004` (unsupported media type) and, with `problemJson`, `EXP3003`
(validation failed).

`problemFromError`, `sendProblem`, `statusOfError`, `statusTitle`,
`problemInstance` and `PROBLEM_JSON` are exported from `@expressots/core` for
a custom handler or filter that wants the same document.
