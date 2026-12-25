---
"@expressots/core": patch
---

v5 (`@expressots/core/next`): a promise with its own `then` is awaited everywhere an application may return one: from `authenticate`, a guard, `combineGuards()`, `anyGuards()`, an async schema and an interceptor, as from a handler. What counts is what its `then` gives. And a `headers` schema that gives `null` or `undefined` now decides what the handler and the interceptors get, as with any other value.
