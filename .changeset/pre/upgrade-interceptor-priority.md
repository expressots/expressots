---
"@expressots/cli": patch
---

`expressots upgrade` knows that `@Interceptor({ priority })` always counts in a project on `@expressots/compat`, and keeps the order its interceptors run in.
