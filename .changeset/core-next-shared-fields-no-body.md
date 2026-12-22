---
"@expressots/core": minor
---

Two fixes in the v5 preview, `@expressots/core/next`.

- **A controller's fields cannot carry one caller's data to the next.** A controller made once per application was frozen one level deep, so an array, object, `Map` or `Set` in a field was still shared, and writable, between requests. `createApp()` now stops with a new code, EXP1010, and names the field. Use a local variable, or keep the state in a `@provideSingleton()` provider; for a constant, use a `const` outside the class or `Object.freeze()`. What a controller injects is not affected, nor is a controller made per request. JavaScript hides `#private` fields from the check and from the freeze, so keep no state in one.
- **`status: 204`, `205` or `304` on a route answers with no body.** A handler that returned a value there answered 500. The value is now dropped. A `Response` the handler returns is still sent as it is.
