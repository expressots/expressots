---
"@expressots/cli": minor
---

Every fix `expressots upgrade` gives works when it is followed word for word, and the report is shorter:

- A module that waits for a blocked one no longer has findings of its own in the text: the cause is printed once, with the modules that wait. `--json` still has every finding, and `waitsFor` names the module that is waited for. Findings that say the same of several files are printed as one.
- `shared-class` with v4's authenticator says to give that a copy of the class, so that a module kept on v4 for `@FileUpload` no longer holds the others back. `@FileUpload` also says how v5 takes an upload.
- `express-response` writes out the `new Response()` that keeps a content type, a file name, a cookie or a redirect. `empty-get` is not reported where the handler answers through `@response()`.
- `string-token` says what replaces a token v4 binds itself, such as `"IPermissionService"`. Exception filters and an error handler of `setErrorHandler()` point to `AppError`, not to a proxy.
- `v4-test` says where to set the variables a test passes as `env`, now that `app.ts` builds the v5 application on import: in the setup file the Jest config names, or in a new one. The README shows a test of both halves.
- An `@expressots/micro` older than `@expressots/core` is named with the version to install, and a `type-error` that is no module's says which code to change.
- After the last step, `app.ts` keeps nothing only the v4 class used. `package.json` and `tsconfig.json` are cleaned also where `overrides` names the adapter, and `notes` says what stays and why. With core from a tarball, `@expressots/micro` gets its own.
