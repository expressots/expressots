---
"@expressots/micro": patch
"@expressots/core": patch
---

`rateLimit()` counts from zero for each `createTestApp()`, so a test no longer gets a 429 for the requests of an earlier one in its file. It takes both packages in this version.
