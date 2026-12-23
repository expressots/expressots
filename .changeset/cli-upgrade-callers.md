---
"@expressots/cli": minor
---

`expressots upgrade` names more of what would let a caller in that v4 refused:

- `auth-provider` quotes an `isAuthenticated()` that asks more than who the caller is, with the routes it decides about: v5 lets in every caller the `Authenticator` returns. The fix for a suspended caller is to return `undefined`, not a caller with no roles.
- A controller that extends a class with v4 decorators is told which guards and interceptors v4 applies from there, on which routes, and to write them on the controller itself. "Inject it instead of extending it" alone took the guards away.
- `env-order` is new: it names each line that reads `process.env` while its file is loaded, with the routes whose guards use it. v4 ran those lines before `loadEnvSync()`, v5 runs them after.
