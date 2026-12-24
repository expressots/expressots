---
"@expressots/core": patch
---

`@expressots/core/next`: an error thrown while a schema checks `query`, `params` or `headers` is always answered, also in a route that reads a body.

- An `authenticate()` result that is no object, such as `true`, is no caller, and the route answers 401. Return an object: `{ details, roles }`.
