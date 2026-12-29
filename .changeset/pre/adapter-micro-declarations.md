---
"@expressots/adapter-express": patch
---

An application that exports its `micro()` compiles with `declaration: true` under pnpm. Its type names `MicroRequest`, which this package exports, and no longer a package below `@types/express` (TS2742).
