---
"@expressots/adapter-express": patch
---

- `@StreamResponse()`: a stream or an async iterator that the handler returns is refused with an error (`EXP2002`) that names the fix, unless content negotiation gives it to a formatter of your own. An iterator was answered with 200 and `{}`. Write it in the handler: `await pipeline(Readable.from(rows), res.type("text/plain"))`. Any other value is sent as before.
- An upload handler of the whole application beside a `@FileUpload()` on a route is named in a warning at the start, with the routes and the fix. The body of a request is read once, so such a route refuses every form.
- `micro()`: `setErrorHandler({})`, or an object without `problemJson`, sets nothing, and a warning at the start says so with the fix. Errors are answered as before.
