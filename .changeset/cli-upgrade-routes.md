---
"@expressots/cli": minor
"@expressots/core": patch
---

`expressots upgrade` shows what routes, parameters, statuses, guards and interceptors become on the v5 API. v4's route decorators become `@GET`…`@DELETE` with their schemas, status, guards and interceptors as options, and the handler takes one object. `id: number` becomes `z.coerce.number()`. Guard classes that read only the caller and the path, and interceptor classes that hand on what `next.handle()` gives, are rewritten; others stay blocked with a fix. In an application with an authenticator, each route v4 left open gets `public: true`. Only the application class is left in `unfinished`. Still nothing is written.

The report also names answers it missed before: 403 that becomes 401 where a guard runs before `@RequireAuthentication()`, a query value sent twice, text answered with a status from `@Http()`, and guards and interceptors that throw, catch or change the result.

`llms.txt` of `@expressots/core` says what `unfinished` still holds.
