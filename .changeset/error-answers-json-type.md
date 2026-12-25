---
"@expressots/core": patch
"@expressots/adapter-express": patch
---

Error answers are always sent as JSON, whatever content type the handler or a middleware had set for the answer that was not sent.

- **Error handlers.** `{ code, error }` is `application/json`. With `problemJson: true`, and from the built-in exception filters, it is `application/problem+json`.
- **`sendErrorResponse()` of an exception filter.** A JSON type the filter sets itself stays, `application/vnd.api+json` for example. Any other type becomes `application/json`. Without a type it is `application/problem+json`, as before.
- **Other answers of the framework.** The same holds for a failed validation, a refused upload, `406`, the health check, the view debugger, a lazy module that is not ready, `404` of `micro()`, the errors of `createProxy()` and the `500` of `vercelAdapter()`.

Status and body are the same as before, and so is everything a handler sends itself.
