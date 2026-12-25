---
"@expressots/core": patch
"@expressots/micro": patch
---

v5 (`@expressots/core/next`) and micro: where a promise with its own `then` is taken, a rejection of the promise itself that its `then` does not hand on is no longer left unhandled.
