---
"@expressots/core": patch
---

When a v4 application does not start because of its environment, the error has the code `EXP4008`, and `expressots check --json` reports it with the names of the missing variables. It said "The application exited with code 1 before reporting a result."

- This covers a missing `.env.{environment}` file, a `required` variable without a value in CI or with `skipFileLoading`, and one without a value in the file or in `process.env`. The message says who asked, why and how to fix it, and never shows a value. A missing file now also names the `required` variables that have no value yet.
- The errors keep their names (`EnvFileNotFoundError`, `CIEnvValidationError`, `EnvValidationError`) and are a `FrameworkError`, with `code` and `details`. When the files of several environments are missing, the error is an `EnvFileNotFoundError` too, and names first the file this start needs.
- An error while `bootstrap()` reads its configuration is reported by a check run too.
- The texts are shorter. Code that compares the message should compare `error.code`.

Nothing changes in when an application starts or fails.
