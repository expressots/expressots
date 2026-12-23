---
"@expressots/cli": minor
---

`expressots upgrade` names more of what would let a caller in that v4 refused:

- `auth-provider` quotes an `isAuthenticated()` that asks more than who the caller is, with the routes it decides about: v5 lets in every caller the `Authenticator` returns. The fix for a suspended caller is to return `undefined`, not a caller with no roles.
- A controller that extends a class with v4 decorators is told which guards and interceptors v4 applies from there, on which routes, and to write them on the controller itself. "Inject it instead of extending it" alone took the guards away. A base class `upgrade` cannot follow (`extends Guarded(Base)`), or one of another package, blocks and says what to look for.
- A v4 name in a helper file blocks the modules whose classes use it or are given to it, as `lock(MyController)`. So does a guard that returns `any`: v5 lets in for `true` alone, v4 also for `1` or a `GuardResult` that allows.
- A fix that says to refuse a request names the route's own `middleware` first, and says that v5 matches paths in any case.
- `env-order` is new: it names each line that reads `process.env` while its file is loaded, with the routes whose guards use it. v4 ran those lines before `loadEnvSync()`, v5 runs them after. `process["env"]` and `node:process` under another name count too.
- `auth-provider` names a `getUser()` that throws or answers itself, with the open routes: v4 refused that caller there too, and v5 does not ask the `Authenticator` on a route with `public: true`.
- Middleware of the project that can end a request without passing it on counts as one that may keep callers out: no route behind it is written `public: true`. It may answer with whatever status, also where it calls `next()` as well, call code of the project that throws, or be code `upgrade` cannot read. That holds back ordinary ones too, such as a health answer, a redirect to HTTPS, or CORS written by hand. One that always calls `next()` and sends nothing, as a logger, stays as it was.
- The `express-response` fix writes out the options a cookie has, also where it is cleared, with `maxAge` in seconds. It keeps the status and the type of v4: `Response.json(value, { status: 201, … })` where a `@Post` returns an object, `text/html` for a string, and 204 with no body where v4 dropped it.
