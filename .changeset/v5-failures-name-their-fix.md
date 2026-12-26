---
"@expressots/core": patch
"@expressots/micro": patch
"@expressots/compat": patch
"@expressots/cli": patch
---

v5 preview: more failures name their fix, and more mistakes stop the start.

Refused at start, each with a code, `requestedBy`, `why` and `fix`:

- Options `createModule()` and `serve()` do not have, and a `port`, `fallback`, application or options of the wrong kind. `toNodeHandler()` refuses `port`, `hostname`, `studio` and `shutdown`, and names `serve()`.
- `guards`, `interceptors`, `middleware`, `body`, `params`, `query` or `headers` that is written but undefined: nearly always two files that import each other, and the text says so. The same for `inject()`, a module or an entry of a module.
- `guards`, `interceptors` and `middleware` that are no list, entries without `check()` or `intercept()`, and a schema that is no Standard Schema.
- A route that can never answer, because an earlier one with a parameter takes all its requests: list `/users/me` before `/users/:id` (EXP1009). For the same route twice: delete one or change its path. Only a route that nothing can reach is refused.
- `@controller` and `@GET` without `()` or a path, `requireRoles()` without a role, a role `defineRoles()` does not have, `anyGuards()` of what is no guard, and `on()` or `@onEvent()` without an event or a handler.

An error's own text is part of a 500 only when the environment is `development` or `test`.

`serve({ shutdown: { timeout } })` with a wrong timeout throws EXP4006, no longer a `RangeError`. An instance as `authenticate` is EXP1007, no longer EXP1001. A misspelled option is answered with the list of options. An option that is refused is told by its name and its kind.

`expressots generate` puts a new v5 route in front of the one that would take its requests, `/users/me` before `/users/:id`. Where the modules come in the other order it writes nothing and names the change to `createApp()`.

`expressots upgrade` blocks a route that v4 never reaches, because an earlier one takes all its requests (`shadowed-route`), and names both. It does not reorder routes.
