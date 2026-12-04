---
"@expressots/studio-agent": patch
"@expressots/studio": patch
"@expressots/cli": patch
---

`expressots inspect` reads the routes of an application built with `micro()` or `createMicroAPI()`.

It printed six zeroes for such a project: the scan read decorators, and these applications register their routes and middleware by calling functions. The calls are read now. For the `micro` template:

```text
0 controllers, 3 routes, 0 services, 0 providers, 1 middleware, 0 modules. Read from ./src; nothing was run.

Routes
  GET   /        app -> (inline)
  POST  /echo    app -> (inline)  (body EchoSchema)
  GET   /health  app -> (inline)

Middleware
  errorHandler  (global, src/api.ts:15)
```

- **Routes.** `app.get()`, `post()`, `put()`, `patch()` and `delete()` on an application built with `micro()`, and `Route.get()` and its like, `Route.define()` included, on one built with `createMicroAPI()`. Each has its method, its path with the application's prefix (`micro({ globalPrefix })`, `setGlobalRoutePrefix()`), the name of its handler or `(inline)`, its middleware, and the schema given to `validateBody()` as its body.
- **Middleware.** `app.use()` and `app.setErrorHandler()`, listed like the middleware an application class sets up. A middleware mounted under a path, `app.use("/admin", requireAdmin)`, has the scope `path`.
- **Across files.** The application is followed where it is imported by its name, where it is handed to a function as a `MicroApp`, and through chained calls.

In the JSON report such a route has an `app` member, what it is registered on, and no `controller`: it has none. A route declared on a controller is reported as before. `schemaVersion` stays 1.

What cannot be read is said, in `notRead` and under "Not in this report": a route whose path is not written as a string, and an application on which no route was found, because it is reached under a name the scan does not follow.
