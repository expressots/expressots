---
"@expressots/core": patch
---

Something in v5's `createApp([...])` that is no module, such as a controller or a provider, stops the start with `EXP4006`, which names it and its fix: list it in a `createModule([...])`. It was a `TypeError` without a code. `describe()` names the module that a list makes `createApp`, not `combineModules(UserModule, ...)`.
