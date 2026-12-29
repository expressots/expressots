---
"@expressots/core": patch
---

Two errors name the fix that works. EXP1001, for an abstract class that nothing provides, said to mark it with `@provide()` or `@provideSingleton()`: the application then started, and its routes answered 500. It now says to mark a class that is not abstract, or to list `{ provide, useClass or useValue }` in a module. EXP4006, for a module inside `createModule([...])`, now says that modules go in `createApp([...])`.
