---
"@expressots/cli": patch
---

`expressots g interceptor` writes an interceptor that logs method, path and time when the answer is sent, on routes with and without a guard. The opinionated one logs the status too. Its comment says that the route sends its own answer and that exception filters handle its errors. Interceptors you already have are not touched.
