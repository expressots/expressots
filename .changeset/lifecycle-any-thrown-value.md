---
"@expressots/core": patch
---

A provider whose `shutdown()` throws `null`, or rejects with it, no longer keeps the providers after it from being shut down. The log line says what was thrown when it is not an `Error`, where it said `undefined`: `Failed to execute shutdown for Db: pool is busy` for `throw "pool is busy"`. The same holds for `bootstrap()`, and the start then fails with the value that was thrown.
