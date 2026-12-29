---
"@expressots/core": patch
"@expressots/micro": patch
---

Documentation only. `emit(event, { defer: true })` starts the listeners at once, so what they do before their first real wait delays the response. `status` in `describe()` is what the route names, else 200, also where it answers 204 because its handler returns nothing. micro's README says which wrong `Content-Length` is a 500 and which one closes the connection.
