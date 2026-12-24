---
"@expressots/core": patch
---

v5 preview: a result of `authenticate()` without `details` is refused, with an error that names the fix.

An object says who is calling when it has `details`. One without, such as `{}`, a `Response` or a user object returned as it is, used to count as a caller. The request is now a 500, and the log names the authenticator and the fix (EXP4016): return `{ details, roles }`, or `undefined` for no caller. `{ details: undefined }` is still a caller, and `undefined`, `null`, `true` and a string are still no caller: 401.
