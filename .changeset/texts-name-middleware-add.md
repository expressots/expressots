---
"@expressots/core": patch
"@expressots/adapter-express": patch
---

The fix of the `EXP4012` warning and the documentation comments name `this.Middleware.add()`. They named `addMiddleware()`, which the type of `this.Middleware` does not have.
