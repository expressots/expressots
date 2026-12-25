---
"@expressots/adapter-express": patch
"@expressots/core": patch
---

A provider whose `bootstrap()` still runs after 10 seconds is named in the log, once: the start waits for it. The texts about the start of a v4 application now say that the port opens before `postServerInitialization()` and the providers' `bootstrap()`, and how to be ready first: `await this.getRequestListener()` in an override of `listen()`, before `super.listen()`. They also name what differs then.
