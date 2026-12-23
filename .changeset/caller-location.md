---
"@expressots/core": patch
---

`describe()` and Studio show the right file for a v5 module or route defined at the top level of a file on Bun, and in every other stack frame without a function name. They showed `    at /app/src/user.module.ts`; it is `src/user.module.ts`. On Windows the file is relative to the project for ES modules too, and has `/` in every case.
