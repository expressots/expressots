---
"@expressots/core": patch
---

The README, `llms.txt` and the doc comments of `createTestApp()` show a v4 test with `shutdown: true`, so a pool or a timer that a provider opened does not keep Jest open after the tests.
