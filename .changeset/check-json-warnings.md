---
"@expressots/cli": patch
"@expressots/core": patch
---

`expressots check --json` has the framework's development warnings under `warnings`, such as `EXP3001` for `@validatedBody()` without a schema, as `{ code, summary, why, fix }`. Before, only the text output showed them. In a v5 project it also names the routes that change data and have no guard. A warning still passes: the exit code does not change.
