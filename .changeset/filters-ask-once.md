---
"@expressots/core": patch
---

Exception filters (`setErrorHandler({ enableExceptionFilters: true })`) answer every error, and are asked once for each. No application has to change.

- `throw "text"`, or any other value that is not an `Error`, is answered as an unexpected error: a 500 problem document from the framework, with nothing of the value in production. Error suggestions failed on such a value, and the caller got Express's HTML page. A filter still receives the value as it was thrown.
- A filter named in `@UseFilters()` that sends nothing was asked again as a global one. The order is as before: the method's filters, the controller's, the application's global ones, the framework's.
- `context.next(error)` in a filter leaves the error to the next filter, and to the framework after the last one, as sending nothing does. It closed the connection, or answered with Express's page. `context.next(otherError)` goes on with that error.
- With `problemJson: true` as well, broken JSON in a body is a 400, the document `problemJson` alone answers with. So is any 4xx that middleware raises for the client (`expose: true`), a body over the size limit (413) for example. It was a 500. Without `problemJson` it still is.
