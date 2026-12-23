---
"@expressots/core": patch
---

The comments of `loadEnvSync()` show it in `src/env.ts`, the first import of `main.ts`. Below the imports, where they showed it, it runs too late for a constant at the top of a file.
