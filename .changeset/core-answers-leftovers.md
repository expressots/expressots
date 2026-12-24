---
"@expressots/core": patch
---

Every answer of the render features ends, and says what the reader needs. No application has to change.

- `RouteRegistry.register()` takes the method in any case: `get` and `GET` of a path are one route.
- `StreamingRenderer`: when a page's stream fails after part of it was sent, the connection is closed, so the client sees that the page broke off. When it fails before that, the client gets a well-formed 500.
- `/__views` and the routes below it answer a failure with a fixed sentence, and log the error with its route.
- The examples for filters, interceptors and health checks send the message of an `AppError`, and a fixed sentence for any other error.
