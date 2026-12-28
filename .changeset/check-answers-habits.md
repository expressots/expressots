---
"@expressots/cli": patch
---

`expressots check` answers habits from NestJS, Express and v4 in a v5 project with the v5 way, where it printed a JavaScript error before.

- A decorator on a parameter, as in `create(@Body() dto)`: the fix shows the schema in the route's options and `create({ body }: Input<typeof Create>)`, with the project's own path and names. `@Inject()` in a constructor is answered with `inject()`.
- A name that `@expressots/core` lacks, as `Injectable`, `Module`, `UseGuards` or `AppExpress`: the message names it, and says what to write in its place.
- `createModule({ controllers: [X] })`: the fix is the one list, with the project's classes.
- A function listed as a guard or an interceptor: the fix is the object, `{ name, check }` or `{ name, intercept }`.
- `@onEvent()` on a method: the fix is a class with `handle(event)`.
