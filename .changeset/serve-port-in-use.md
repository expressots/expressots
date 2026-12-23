---
"@expressots/micro": minor
"@expressots/core": patch
---

`serve()` from `@expressots/micro/node` rejects with `EXP4001` when another process has the port. The message names the port and the fix, a free port through `PORT`, where Node's `EADDRINUSE` stack named neither. Code that compared `error.code` with `"EADDRINUSE"` compares it with `"EXP4001"` now; every other error of the start is unchanged.

The EXP4001 row in `llms.txt` of `@expressots/core` says that `serve()` never takes the port over.
