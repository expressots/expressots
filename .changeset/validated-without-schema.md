---
"@expressots/adapter-express": minor
"@expressots/core": patch
---

In development the application now says at the start when `@validatedBody()`, `@validatedQuery()`, `@validatedParam()` or `@validatedHeaders()` names no schema and nothing else says what to check. The warning (`EXP3001`) comes once per handler, with the reason and the fix, such as `@validatedBody(CreateUserDto)`. Which requests are accepted does not change, and production does no extra work.

The description of `EXP3001` covers this case too.
