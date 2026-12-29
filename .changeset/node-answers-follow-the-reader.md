---
"@expressots/micro": patch
"@expressots/adapter-express": patch
---

A connection's answers keep pace with its client. When a client sends its next requests before the first is answered, and the answers are larger than its socket takes, `serve()`, `toNodeHandler()`, `AppExpress`, `micro()` and `createMicroAPI()` start the next ones once the client has read, so far fewer answers are held in memory. All are sent, whole and in order, and a request that comes alone costs what it did.
