---
"@expressots/studio-agent": patch
---

The Studio agent runs one project scan at a time. `rescan` messages, file changes and calls of `scanRoutes()` that come in while a scan runs share one more scan after it, which reads the newest files. Before, each started a scan of its own. A client whose `rescan` fails gets an `error` message, and `stop()` starts no further scan.
