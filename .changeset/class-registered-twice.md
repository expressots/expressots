---
"@expressots/core": minor
"@expressots/adapter-express": minor
---

A class with two decorators that register it, such as `@provide(X)` and `@controller("/x")`, now stops with `EXP4009`, which names the class, both decorators and the one to remove: "remove @provide(X): @controller() registers it". Before, it stopped with "Cannot apply @fluentProvide decorator multiple times" or "Cannot apply @injectable decorator multiple times".

It covers `@controller`, `@provide`, `@provideSingleton`, `@provideTransient`, `@provideInScope` and `@Provider` in any order, and `@injectable()` below one of them. `expressots check` shows the code, and `expressots check --json` has it with the fix.
