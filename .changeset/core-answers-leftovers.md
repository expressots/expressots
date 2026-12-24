---
"@expressots/core": patch
---

Answers of the render features end, and a failure is described in the log instead of the answer. No application has to change.

- `RouteRegistry.register()` takes the method in any case: `get` and `GET` of a path are one route.
- `StreamingRenderer`: when a page's stream fails after part of it was sent, the connection is closed, so the client sees that the page broke off. When it fails before that, the client gets a well-formed 500.
- `/__views` and the routes below it answer a failure with a fixed sentence, and log the error with its route.
- `checkHealth()`: a check that throws has a fixed `message` in its result, and the log has the provider and the error. A `message` the provider returns itself is kept.
- The examples for filters, interceptors and health checks send the message of an `AppError`, and a fixed sentence for any other error.
