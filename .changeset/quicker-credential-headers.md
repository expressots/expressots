---
"@expressots/micro": patch
---

On Node, `request.headers.get()` finds `authorization`, `cookie` and `x-api-key` with less work, so a guarded route costs about 0.3 µs less. The name of the header is known to be valid and in lower case, and is not looked at again. Every value is checked as before, and what `get()` answers is the same.
