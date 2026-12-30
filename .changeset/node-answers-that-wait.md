---
"@expressots/micro": patch
"@expressots/adapter-express": patch
---

A connection holds a bounded amount of finished answers that wait to be sent, 16 MiB, and is closed beyond it: the server sends the answer under way first, of which a client that is still sending may not get all, and a warning says so once. This holds for `serve()`, `toNodeHandler()`, `AppExpress`, `micro()` and `createMicroAPI()` on Node.
