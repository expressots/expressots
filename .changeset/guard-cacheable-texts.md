---
"@expressots/core": patch
---

The development warning about `enableCaching` and the comments of that option, of `IGuard` and of `@Guard()` say where `cacheable` counts: in `@Guard()` for a guard passed as a class, and in a `cacheable` property for one passed as an instance. They said `@Guard()` alone, which does nothing for `@UseGuards(new MyGuard())`.
