---
"@expressots/cli": minor
"@expressots/core": patch
---

`expressots upgrade --write` moves a project module by module. The modules that are ready go to `createApp()`; the others stay on v4, and the report says why. `src/app.ts` then exports both halves, and `src/main.ts` serves them on one port with `serve(app, { port, fallback })`, which stops both. Run it again as more become ready: they join the same `createApp()`, and the last run takes the v4 half away. `expressots check` must pass for both halves, or every file goes back.

What would change an answer blocks: a route of a module on v5 that shares requests with one still on v4, in either direction (`shadowed-route`); a class that v4's authenticator needs too (`shared-class`); a `createApp()` with another prefix than v4's, or without what replaces v4's `helmet` and CORS. `mixed-state` says what a project on both versions has to know.

A PUT, PATCH or DELETE route with no `@Http()` keeps v4's empty 204: upgrade writes `status: 204` where v4 dropped a value, and the report names those routes. The rule `status-default` is gone.

Express middleware that looks like authentication, by its name or package, now blocks with a plain warning: the routes that move would be open to anyone, and the fix is an `Authenticator` with `requireAuth()` in `createApp()`. Upgrade no longer writes `public: true` on the routes such a middleware covered. If `--without` accepts the loss, `middleware-dropped` names those routes, also after `--write`.

In a project on both versions, `expressots check` and `expressots inspect` say that the routes still on v4 are not covered, as `notCovered` with `--json`. `expressots openapi` says it on stderr, when it writes and when `--fail-on-drift` passes or fails; the document and the exit status are as before.

`llms.txt` of `@expressots/core` describes it.
