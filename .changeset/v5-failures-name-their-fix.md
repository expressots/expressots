---
"@expressots/core": patch
"@expressots/micro": patch
---

v5 preview: more failures name their fix, and more mistakes stop the start.

Refused at start, each with a code, `requestedBy`, `why` and `fix`:

- Options `createModule()` and `serve()` do not have, and a `port`, `fallback` or application of the wrong kind.
- `guards`, `body`, `params`, `query` or `headers` that is written but undefined: nearly always two files that import each other, and the text says so. The same for `inject()`, a module or an entry of a module.
- `guards`, `interceptors` and `middleware` that are no list, entries without `check()` or `intercept()`, and a schema that is no Standard Schema.
- A route that can never answer, because an earlier one with a parameter takes all its requests: list `/users/me` before `/users/:id` (EXP1009).
- `@controller` and `@GET` without `()` or a path, a controller without routes, `requireRoles()` without a role, a role `defineRoles()` does not have, `anyGuards()` of what is no guard, and `on()` or `@onEvent()` without an event or a handler.

An error's own text is part of a 500 only when the environment is `development` or `test`.

`serve({ shutdown: { timeout } })` with a wrong timeout throws EXP4006, no longer a `RangeError`. An instance as `authenticate` is EXP1007, no longer EXP1001. A misspelled option is answered with the list of options.
