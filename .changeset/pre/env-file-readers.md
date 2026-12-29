---
"@expressots/core": patch
---

v5: the fix of `EXP4008` says who reads `.env`: `expressots dev` and Bun do, and Node needs `--env-file-if-exists=.env`. It named only the last.
