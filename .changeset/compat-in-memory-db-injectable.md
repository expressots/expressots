---
"@expressots/compat": patch
---

- `InMemoryDBProvider` can be registered with `Provider.register(InMemoryDBProvider, Scope.Singleton)` and injected, and a repository can extend its `BaseRepository`, as the documentation shows. Both ended in EXP1002: the classes had no `@injectable()`. If you applied `injectable()` to one of them yourself, remove that: a second one is refused.
