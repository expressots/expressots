---
"@expressots/core": patch
---

An application without a `.env` file can use `required`. With `envFileConfig: { required: ["DATABASE_URL"], validateFile: false }` and no `.env.{environment}`, `bootstrap()` starts when `process.env` has a value for every required variable. It refused, and named them all as missing. With `validateFile: false` and `validateValues` on, as it is in production, it also refused when nothing was `required`.

- Without `validateFile: false` a missing file stops the start as before. The error now names `validateFile: false` as the way out for an application that has no file on purpose.
- When a variable has no value and there is no file, the error says so, and names only the variables without one.
