---
"@expressots/compat": patch
---

- `@OnEvent(Event, { priority: 0 })` runs before priority 1. It ran as if it had none, which is 100.
