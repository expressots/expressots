---
"@expressots/cli": patch
"@expressots/compat": patch
---

`expressots upgrade` says what is wrong in a project whose `@expressots/micro` is `npm:@expressots/compat@…`, as the CLI of 4.6 wrote it: run `npm install "@expressots/micro@^5.0.0"`. The README of `@expressots/compat` names `@expressots/cli`, `@expressots/studio` and `@expressots/studio-agent` among the packages that go to `^5.0.0`.
