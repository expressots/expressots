---
"@expressots/cli": patch
---

Corrections to `expressots upgrade` from a second trial:

- A list of modules with comments no longer stops it with "two edits of src/app.ts overlap" when some modules stay on v4. Every comment is kept once.
- The fix of `shared-class` for what v4's authenticator uses can be followed: a copy listed in a module is not asked to be copied again.
- `type-error` says "may be missing" only for a value that may be. For `@principal()` it says `Principal<Account>`, for the whole query `@validatedQuery(schema)`.
- `shadowed-route` also compares modules something else blocks. What can only come later, a `type-error`, is announced once in `notes`.
- `@injectable()` on a base class is taken away, not blocked. A handler that only throws is not `empty-get`. An application that extends a class of the project is named with what to do, exit status 2. `@cookies()` is offered only where v4 parses cookies.
- Named now: text class-validator turned into a number, two parameters in one part of a path, a returned `Buffer`, a redirect with no body, and where the message of an error goes without exception filters.
- `middleware-dropped` no longer calls a route open that another middleware keeps closed, and covers middleware that changes the request.
- `class-schema` says whether v4 applies the rules of a class that only a type names, and `.nullish()` for `@IsOptional()`. A caller cast to a class in a guard gets the advice of `Principal<Account>`.
- The text asks for an `Authenticator` once, with every controller that needs it. `--json` keeps one finding for each module, and `about` says how each begins.
