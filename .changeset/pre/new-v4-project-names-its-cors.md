---
"@expressots/cli": patch
---

A project made with `expressots new --compat` starts without the warning EXP4021. Its `src/app.ts` says that no other website may read the answers, `security: { cors: { origin: [] } }`, and a comment shows how to allow one.
