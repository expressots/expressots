---
"@expressots/core": patch
---

v5's `createApp()` takes controllers beside modules: `createApp([UserModule, HealthController])`, or `createApp(HealthController)` alone. A class with `@controller` or a record from `defineController` needs no module file of its own.

- `describe()`, `expressots check`, `inspect` and Studio show these controllers in a module named `createApp`. It is the module a list always made, whose name was `combineModules(UserModule, ...)`.
- A provider, an event handler or a class without `@controller` in the list stops the start with `EXP4006`, which names it and says where it belongs. It was a `TypeError` without a code.
