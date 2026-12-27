---
"@expressots/adapter-express": major
---

With `addValidation()`, a typed parameter beside one that names a schema, as `dto` in `@validatedQuery(QueryDto) query, @body() dto: CreateDto`, is treated as it is when it stands alone. 4.6.4 checks its value and hands it over as it arrived. What changes for a running application:

- The parameter reaches the handler as its class made it: an instance of the class, with the values converted to the declared types, so `?limit=10` is the number `10`. Fields with `@Exclude()` are left out, and `@Expose()` and `@Transform()` apply.
- `defaultOptions` count for it. With `stripUnknown`, a field without `@Expose()` is left out, and a required one then gets 400. With `group`, a class without a rule in that group gets 400.
- A body that was not sent gets 400, also where each field of the class is optional.
- Rules of class-validator need `class-transformer`. Without it the start is refused with `EXP3002`, where 4.6.4 logs a warning: install it.

With `autoDetection: false` no type is read, and such a parameter arrives unchecked, as it was sent.
