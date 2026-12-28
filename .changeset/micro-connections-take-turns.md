---
"@expressots/micro": minor
---

On Node, `serve()` and `toNodeHandler()` serve every connection in turn. A client may send its next requests on an HTTP/1.1 connection before the first is answered: up to 64 of them now start in one turn of the event loop, the next in the turns after it, and the other connections are served in between. The answers come in order, as before, and the connection stays open. Many streamed answers at once on a connection also no longer make Node print `MaxListenersExceededWarning`.
