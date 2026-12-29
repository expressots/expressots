---
"@expressots/micro": patch
"@expressots/adapter-express": patch
---

A connection holds a bounded amount of finished answers that wait to be sent, 16 MiB, and is closed beyond it, once the answer under way is sent. This holds for `serve()`, `toNodeHandler()`, `AppExpress`, `micro()` and `createMicroAPI()` on Node.
