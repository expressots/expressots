---
"@expressots/adapter-express": minor
"@expressots/core": minor
---

`@validatedBody(schema)` applies its schema: zod and yup included, and without further setup.

A decorator that names a schema says the value is validated. In three cases it
was not, and nothing said so.

- **A zod or yup object schema was never recorded.** The decorator took it for
  an options object, because both libraries give an object schema a `partial`
  method and options were recognised by `"partial" in value`.
  `@validatedBody(z.object({ … }))` validated nothing. Options are now
  recognised as a plain object literal whose keys are all option names.
- **Only class-validator had an adapter registered.** A zod or yup schema found
  no adapter, and the value passed. The zod and yup adapters, which ship in
  `@expressots/core`, are now registered by default. They recognise their
  schemas by shape and load nothing until used, so this costs an application
  without those libraries nothing. `addValidation({ adapters: [ZodValidatorAdapter] })`
  still works and is no longer needed.
- **Without `this.Middleware.addValidation()` the decorators did nothing.** A
  schema named in `@validatedBody`, `@validatedQuery`, `@validatedParam` or
  `@validatedHeaders` is now applied either way. `addValidation()` still
  switches on what is inferred: validation from a parameter's type, and smart
  field detection.

A schema that no registered adapter can apply is refused instead of ignored:
the request is answered with 500 and the log carries `EXP3004`, the handler's
name and the fix (register an adapter with `addValidation({ adapters })`).

**If you upgrade and a route starts answering 400,** its `@validatedBody`
schema is being applied for the first time. Until now that route accepted
every body.
