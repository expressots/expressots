---
"@expressots/cli": minor
"@expressots/core": patch
---

`expressots upgrade` shows what each ready module becomes on the v5 API, as a diff per file and as `changes` in `--json`: injection, providers, modules, events and life cycle. The whole project is type-checked in memory with the changes, and a module whose rewrite brings an error is blocked with `type-error`, the v4 line and TypeScript's message.

`@provide()` becomes `@provideSingleton()` only where no caller can tell. A class that computes a field's first value (`Date.now()`), sets a field through a cast or a pattern, or hands `this` to other code stays one per request, and is now listed under `request-scope`.

`llms.txt` of `@expressots/core` names `changes`.
