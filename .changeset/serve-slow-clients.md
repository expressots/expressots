---
"@expressots/micro": patch
---

A stop on a signal no longer cuts off a large answer that a slow client is still reading. `serve()` tells the v4 application behind it how much of `shutdown.timeout` is left, so `serverShutdown()` runs also when a v4 provider hangs.
