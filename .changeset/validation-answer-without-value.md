---
"@expressots/core": patch
---

The 400 of a failed validation no longer repeats the value. Each entry of `errors` keeps the field, the rule (`code`) and the message, for class-validator, zod and yup.

- `received` is gone from the entries. `onValidationError` and `HelpfulErrorFormatter.formatCustom()` still get it, on the server.
- Where a library's own message ends with the value, that end is left out: yup's ``age must be a `number` type`` and zod 3's `Invalid enum value. Expected 'free'`. A message your schema sets is sent as written.
- When a transform fails with a `SyntaxError` or a `TypeError`, as `JSON.parse` does, the message is `Validation failed unexpectedly`.
