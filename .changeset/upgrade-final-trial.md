---
"@expressots/cli": patch
---

`expressots upgrade` keeps the body limit v4 had where `parse()` is called twice, or after `applyPreset()`: v4 keeps the first call's parsers, and `upgrade` wrote `maxBodySize` from the last one, so larger bodies would have got a 413. Where an `AppError` has v4's service argument or comes from a static as `AppError.notFound()`, it keeps `@expressots/compat` and names the line: the code did not compile after the last install. It takes `--without` more than once, no longer asks again to copy a class only the authenticator uses, and its fixes for string tokens, class-validator classes and tests that use `baseUrl` work as written. Where v4 signs callers in in more than one way, `upgrade` now names every route a further kind of caller gets into, also in modules written by hand, says to give each kind its role before you deploy, and names `limits.fileSize` and the status 201 for `@FileUpload()`.
