---
"@expressots/micro": patch
---

On Deno, `fetch(request)` with the request a handler was given under `serve()` fails with an error that names the fix, `request.clone()`, as on Node.
