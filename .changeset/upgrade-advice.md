---
"@expressots/cli": patch
"@expressots/core": patch
---

Five texts of `expressots upgrade` now work when they are followed as printed. What `--write` writes is the same.

- **`@FileUpload()`:** the printed upload handler refuses what is not one file with 400, before it looks at the size. The text also says that v4 refuses files in other fields and v5 does not. A `@request()` beside `@FileUpload()` no longer gets a fix of its own.
- **`req.session`:** v5 has no session of its own, and the fix says so: keep the controller on v4, or keep the state in a service, by the caller's id.
- **An interceptor that reads the context:** the fix gives the order that works. Take that out, run `upgrade --write`, then put it back in v5's form.
- **A test of both halves:** the text says that the last run blocks until `fallback` and v4's class are out of the test.

The upload example in the README of `@expressots/core` has the same check.
