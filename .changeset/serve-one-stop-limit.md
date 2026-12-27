---
"@expressots/micro": patch
---

`shutdown.timeout` of `serve()` limits the whole stop, and is 8 seconds by default: requests that never end leave time for `stop()`, and a `stop()` that hangs leaves time for the v4 application behind it. The log names what did not finish. A second Ctrl+C ends the process at once; a repeated SIGTERM still loses no request. On Bun, a stop no longer cuts off a large answer that a slow client is still reading.
