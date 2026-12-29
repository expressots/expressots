---
"@expressots/cli": patch
---

`expressots upgrade` reports when the limit for JSON bodies or forms gets larger. v4 had one for each, v5 has one for both, `maxBodySize`, and the larger one is written there. It also names the cause where v4's CORS has a RegExp as `origin`, which `cors()` of v5 does not take, and prints the function to write in its place. It said before only that the rewritten code does not compile.
