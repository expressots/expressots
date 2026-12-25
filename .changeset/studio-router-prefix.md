---
"@expressots/studio-agent": patch
---

Studio shows the full path of routes on a router that the application mounted by hand, also with `router` 2.3.0 (Express 5.3.0), and no longer puts the global prefix before routes outside it.

A route given a list of paths, `app.get(["/a", "/b"])`, shows as one route for each path, not as `/a,/b`.
