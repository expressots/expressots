---
"@expressots/micro": patch
---

On Node, `request.headers.get()` finds `authorization`, `cookie` and `x-api-key` with less work, which every guarded route that reads one gains from. The name of the header is known to be valid and in lower case, and is not looked at again. Every value is checked as before, and what `get()` answers is the same.
