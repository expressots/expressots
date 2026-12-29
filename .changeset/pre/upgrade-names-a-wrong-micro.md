---
"@expressots/cli": patch
"@expressots/compat": patch
"@expressots/core": patch
---

`expressots upgrade` and `expressots check` say what is wrong in a project whose `@expressots/micro` is `npm:@expressots/compat@…`, as the CLI of 4.6 wrote it, and give the install command of the project's package manager: `npm install "@expressots/micro@^5.0.0"`. `check` answered `Class extends value undefined is not a constructor or null`; it is `EXP4022` now. The README of `@expressots/compat` names `@expressots/cli`, `@expressots/studio` and `@expressots/studio-agent` among the packages that go to `^5.0.0`.
