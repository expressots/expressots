---
"@expressots/core": patch
---

Three fixes to the v5 preview's guards, found by running the preview template against Studio:

- A guard that comes twice on a route runs once: the same guard class, or the same built-in guard, as when a route repeats the application's `RequireAuth()` to type its principal. `describe()` and Studio list it once.
- An untyped guard beside a typed one no longer erases the principal's type: with `guards: [RequireAuth<Account>(), Audit]` the handler's principal stays `Principal<Account>`. Route options are inferred as `const` (TypeScript 5.0 or later), so each guard keeps its own type.
- `describe()` lists the `EventEmitter` every application has (module `createApp`), so a map's edge to it, which shows who publishes events, points at a node.
