---
"@expressots/cli": patch
---

The Compose file of `expressots containerize` lists the variables that the application needs, as `ADMIN_TOKEN: ${ADMIN_TOKEN:?set ADMIN_TOKEN}`, so `docker compose up` names the missing one and stops. A v5 preview project got none of them, and its container restarted without end.

- The names come from the schema of `defineEnv()` in a v5 preview project, and from `envFileConfig.required` of `bootstrap()` in a v4 one. The source is read and never run. A field with a default, or an optional one, is left out.
- No value of a `.env` file and no default is written. A variable that the file's own `env_file` or database service has is not asked for again.
- What the source does not say, such as a schema that a function makes, is left out, and the command names it.
- The names are no longer read from comments, and `DATABASE_URL` is also asked for when the project has no database service.

A Compose file that was generated earlier stays as it is until the command runs again with `--force`.
