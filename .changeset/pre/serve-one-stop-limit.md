---
"@expressots/micro": major
---

For those who used the v5 preview of 4.6: `shutdown.timeout` now limits the whole stop, 8 seconds by default.

Requests that never end leave time for `stop()`, and a `stop()` that hangs leaves time for the v4 application behind it, whose `serverShutdown()` also runs when a v4 provider hangs. The log names what did not finish. A second Ctrl+C ends the process at once; a repeated SIGTERM still loses no request. A stop on a signal no longer cuts off a large answer that a slow client is still reading, on Bun too.
