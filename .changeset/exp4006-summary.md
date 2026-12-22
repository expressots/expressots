---
"@expressots/core": patch
---

The catalogue's entry for EXP4006 is true for every function of `@expressots/micro` that refuses an option, not only `cors()` and `secureHeaders()`: `rateLimit()` raises it too, and so do `serve()` and `toNodeHandler()` for `trustProxy`.
