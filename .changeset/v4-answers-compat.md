---
"@expressots/compat": patch
---

- `this.Middleware.static({ spa: true })`: the index file no longer answers in place of a controller's route. It is for a GET or HEAD request that accepts HTML and that neither a file nor a route answers, and only below `prefix`. Everything else gets the 404: another method, a client that prefers JSON (axios does by default), and a path outside `prefix`. Each prefix can have an index file of its own. It needs `@expressots/adapter-express` of the same release.
- A validated body that was not sent is checked like an empty one: the 400 names the fields that are missing, and a DTO whose properties are all optional passes. `ValidateDTO` answered 500, `@validatedBody()` a 400 with "Validation failed unexpectedly". A list, a string or `null` in place of an object is named in the 400 too.
- Problem documents: the `type` of an unexpected error is the one of its status. An error with status 409 had the type `internal-server-error` with the title "Conflict". The message stays withheld.
- `addContentNegotiation()`: text, CSV and XML write an object without a prototype, as `Object.create(null)` makes it, like any other object. It was a 500, or JSON in place of CSV.
- `bootstrap()` that fails ends the process on Node 24 and later too, where `process.exit()` can hang.
