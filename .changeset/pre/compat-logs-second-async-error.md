---
"@expressots/compat": patch
---

When two dependencies of a class both fail asynchronously, the log has the second error too. The caller gets the first one, as before. This holds for the constructor, for properties, for `@multiInject()` and for `getAllAsync()`.
