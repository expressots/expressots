---
"@expressots/core": patch
---

v5 preview: a result of `authenticate()` without `details`, or an error it returns, is refused, with an error that names the fix.

An object says who is calling when it has `details`. For one without, such as `{}`, a `Response` or a user object returned as it is, and for an error that is returned, the request is a 500, and the log names the authenticator and the fix (EXP4016): return `{ details, roles }`, or `undefined` for no caller, and throw an error. `{ details: undefined }` is a caller, and `undefined`, `null`, `true` and a string are no caller: 401.
