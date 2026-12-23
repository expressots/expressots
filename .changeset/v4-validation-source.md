---
"@expressots/adapter-express": patch
---

A schema is applied to the value its parameter reads, in every class that serves the route:

- A route that a controller inherits from a parent class is checked with the schemas the parent names in `@validatedBody(Schema)`, its siblings and `@Validate(Schema)`. They were ignored, so the input reached the handler unchecked. A child that names schemas for the method itself uses its own.
- With `addValidation()`, the rules of a parameter's type are applied to what its decorator reads: `@query()`, `@param()`, `@headers()` and `@cookies()`, a named value included. They were applied to the body, which then replaced the argument. The caller of `@principal()` is no longer replaced by the request's body.
- `@Validate(Schema)` checks what the parameter's own decorator reads, in either order, and not always the body.

Requests that passed unchecked can now be answered with 400.
