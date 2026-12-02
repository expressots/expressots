---
"@expressots/adapter-express": patch
---

`expressots check` no longer starts a micro API for real.

An application built with `micro()` or `createMicroAPI()` reaches the port by
its own `listen()`, which did not know about check runs: `expressots check`
started the server, took the port, and waited until its timeout. Both now stop
before listening in a check run, report the routes that registered, and exit
with status 0.
