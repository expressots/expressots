---
"@expressots/compat": major
---

`setErrorHandler()` without `problemJson` answers a body that is broken with 400 and one that is too large with 413, where 4.x answered 500. So does any request that middleware refused, which is a 4xx error with `expose: true`, and a path that cannot be decoded: `{ "code": 413, "error": "request entity too large" }`. With `enableExceptionFilters` it is a problem document with the same status. Such a refusal is not logged as an unhandled error. Any other error is answered with 500, as before.
