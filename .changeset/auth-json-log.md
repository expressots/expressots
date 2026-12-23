---
"@expressots/core": patch
---

`@expressots/core/next` exports `log` and `ENVIRONMENT` of `@expressots/micro`, marked `@internal`, so a package built on the v5 preview logs in the application's format: one line of JSON for each entry in production. Applications do not need them.
