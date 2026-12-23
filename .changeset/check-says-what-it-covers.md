---
"@expressots/cli": patch
"@expressots/core": patch
---

The help of `expressots check`, and core's `llms.txt`, say what a passing check covers (modules, routes, dependencies) and what it does not: no provider's `bootstrap()` runs, so a wrong secret or an unreachable database passes. The check itself is unchanged.
