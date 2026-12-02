---
"@expressots/adapter-express": minor
"@expressots/core": patch
---

Applications built with `micro()` can answer errors as problem documents and validate a request body.

- `app.setErrorHandler({ problemJson: true })` answers every failure as an RFC 9457 problem document (`application/problem+json`), in every environment: an error a route throws, and a request for a route that does not exist. An `AppError` keeps its status and message. Any other error is answered with 500 and logged, and its message is sent outside production only. Passing a function still installs a handler of your own.
- `validateBody(schema)` is middleware for a route written as a function, where there is no parameter to put `@validatedBody` on: `app.post("/users", validateBody(CreateUser), (req) => ...)`. The schema is a zod schema, a yup schema or a class-validator class. A body that does not pass is answered with 400 and the list of fields that failed, and the handler does not run.
- With no error handler set, a micro application now answers an uncaught error with a problem document outside production, as an application class does since this release. In production it answers as before.
- The 404 response of a micro application carries the code `EXP2003`.

The `micro` template uses both: it calls `setErrorHandler({ problemJson: true })`, ships one validated route, and its test runs against the application the template exports.
