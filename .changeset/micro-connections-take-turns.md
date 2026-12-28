---
"@expressots/micro": minor
---

One connection can no longer take up the whole server. A client that sends many requests at once on one HTTP/1.1 connection has up to 64 of them taken at a time by `serve()` and `toNodeHandler()` on Node, and the other connections are served before its next ones. Every request is still answered, in order, and the connection stays open. Many requests at once on a connection also no longer make Node print `MaxListenersExceededWarning`.
