---
"@expressots/core": patch
"@expressots/adapter-express": patch
---

The framework's own 401 carries `WWW-Authenticate: Bearer`, and its 401 and 403 carry `Cache-Control: no-store`. A header the application has set on the response stays, so set `WWW-Authenticate` there to name another scheme. An answer your own handler or filter writes is not changed.
