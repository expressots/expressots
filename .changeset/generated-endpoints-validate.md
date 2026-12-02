---
"@expressots/cli": minor
---

New projects and generated endpoints validate their input and answer errors as JSON.

**`expressots g service` and `expressots g dto` write a schema.** A generated
endpoint typed its body with an empty interface, which does not exist at
runtime, so nothing could check the body against it. The generators now look at
the project's `package.json` and write the request DTO in the validation
library it has, and the controller names it in `@validatedBody`:

| Installed                             | The request DTO is                              | The controller takes                      |
| ------------------------------------- | ----------------------------------------------- | ----------------------------------------- |
| zod                                   | `z.object({})` with the type inferred from it   | `@validatedBody(CreateUserRequestSchema)` |
| class-validator and class-transformer | a class                                         | `@validatedBody(CreateUserRequestDTO)`    |
| yup                                   | `yup.object({})` with the type inferred from it | `@validatedBody(CreateUserRequestSchema)` |
| none of them                          | the interface, as before                        | `@body()`, as before                      |

zod is used when more than one is installed. With none installed the output is
what it was, and the command says how to get a checked body (`npm install zod`,
then generate again). `I<Name>RequestDTO` is exported in every case, so a use
case that imports it needs no change. Files already in a project are not
touched.

**`expressots new` starts on the safe path.** The `application` and
`application-with-events` templates now:

- call `this.Middleware.setErrorHandler({ problemJson: true })`, so every
  failure is answered as `application/problem+json`;
- ship one validated endpoint, `POST /api/echo`, with a zod schema in
  `@validatedBody`, and tests for a valid body, a rejected body and a missing
  route;
- depend on zod;
- import test helpers from `@expressots/core/testing`.

Their `AGENTS.md` describes both patterns.
