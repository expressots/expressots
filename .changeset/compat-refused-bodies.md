---
"@expressots/compat": major
"@expressots/adapter-express": patch
---

`setErrorHandler()` without `problemJson` answers a body that is broken with 400 and one that is too large with 413, where 4.x answered 500. So does any request that middleware refused, which is a 4xx error with `expose: true`, and a path that cannot be decoded: `{ "code": 413, "error": "The request body is too large. Send a smaller body, or split it over several requests." }`. With `enableExceptionFilters` it is a problem document with the same status. Any other error is answered with 500, as before.

What the body parser refuses is answered with a fixed text that names the fix, with and without `problemJson`, with exception filters and without an error handler. That includes an error thrown in the parser's `verify` option and a body that cannot be decompressed. The status stays, and the error itself is logged as a warning: `Refused POST /orders with 403`. A client that compares the text, such as `request entity too large`, has to compare the status instead. An `AppError` and an error made with `http-errors` keep their message, also when `verify` throws them.
