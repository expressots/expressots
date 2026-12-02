---
"@expressots/core": minor
---

A request is refused when its validation rules cannot be applied.

With `this.Middleware.addValidation()` on and class-validator or
class-transformer missing, a body typed with a class-validator class was
accepted unchecked. Outside production a warning (`EXP3002`) said so; in
production nothing did. The usual way to get there is to install
class-validator and forget class-transformer, which it does not depend on.

A request for a class that **declares rules** is now answered with 500 in every
environment, and the log names the class, the missing package and the fix:

```text
CreateUserDto declares validation rules, but class-transformer could not be loaded, so the rules cannot be applied.
  Why: accepting the value unchecked would let through what the rules forbid, so the request is refused.
  Fix: install class-validator and class-transformer in the application.
  Code: EXP3002
```

- A class that declares no rules has nothing to apply. Its requests are served
  as before, with the development warning.
- An application that has both packages installed is not affected.
- The failure is a server error, not a validation error: the client is not told
  about the application's setup.

**If you upgrade and a route starts answering 500 with `EXP3002` in the log,**
install both packages: `npm install class-validator class-transformer`. Until
now that route accepted every body.
