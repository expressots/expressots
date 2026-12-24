---
"@expressots/core": patch
---

Comments about guards say what works. The examples of `combineGuards()` and `whenGuard()` pass `RequireRole("admin")`, a guard, where they passed the decorator `RequireRoles("admin")`, and the example of `RoleGuard` no longer calls the class without `new`.

The development warning about `defaultGuardPriority` and the comment of that option say where a priority counts: in `@Guard()` for a guard passed as a class, and in a `priority` property for one passed as an instance.
