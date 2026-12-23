---
"@expressots/cli": minor
---

`expressots upgrade` names more of what would let a caller in that v4 refused:

- `auth-provider` quotes an `isAuthenticated()` that asks more than who the caller is, with the routes it decides about: v5 lets in every caller the `Authenticator` returns. The fix for a suspended caller is to return `undefined`, not a caller with no roles.
- A controller that extends a class with v4 decorators is told which guards and interceptors v4 applies from there, on which routes, and to write them on the controller itself. "Inject it instead of extending it" alone took the guards away.
- `env-order` is new: it names each line that reads `process.env` while its file is loaded, with the routes whose guards use it. v4 ran those lines before `loadEnvSync()`, v5 runs them after.
- `auth-provider` names a `getUser()` that throws or answers itself, with the open routes: v4 refused that caller there too, and v5 does not ask the `Authenticator` on a route with `public: true`.
- Middleware of the project that can answer a request without calling `next()`, with whatever status, counts as one that may keep callers out: no route behind it is written `public: true`. That holds back ordinary ones too, such as a health answer, a redirect to HTTPS, or CORS written by hand. One that always calls `next()`, as a logger, stays as it was.
- The `express-response` fix writes out the options a cookie has, also where it is cleared, with `maxAge` in seconds. It keeps the status and the type of v4: `Response.json(value, { status: 201, … })` where a `@Post` returns an object, `text/html` for a string, and 204 with no body where v4 dropped it.
