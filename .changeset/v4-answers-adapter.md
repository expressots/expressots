---
"@expressots/adapter-express": patch
---

- The index file of `this.Middleware.static({ spa: true })` comes after the routes of the controllers, and only below its `prefix`. It answered every request that no file matched. Middleware that is added after `static()` now runs for the page too.
- A handler's parameter without a decorator is no longer validated beside one whose schema is named, as in `create(@validatedBody(UserDto) user, request: SomeClass)`. It answered 400 when its class has rules, and gets what Express gives it again. A parameter that relied on being the body needs `@body()`.
