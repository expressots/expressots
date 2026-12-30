---
"@expressots/micro": patch
---

`serve()` rejects with EXP4003 also when the start of the application had failed before it, by `app.start()` or by a request to the exported handler. It rejected with the raw error.
