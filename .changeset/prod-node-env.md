---
"@expressots/cli": patch
---

**Changed:** `expressots prod` starts the application with `NODE_ENV=production`. Before, it set nothing, so the application ran as in development: the Studio agent started and recorded request bodies. Another explicit value, such as `NODE_ENV=staging`, is kept; `development` is not.
