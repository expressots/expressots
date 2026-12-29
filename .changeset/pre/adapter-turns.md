---
"@expressots/adapter-express": patch
---

One connection can no longer take up the whole server. When a client sends its next requests before the first is answered, `AppExpress`, `micro()` and `createMicroAPI()` start at most 64 of them in a turn of the event loop and the rest in the turns after it, between which the other connections are served. All are answered, in order, and there is nothing to set. Behind `serve()` of `@expressots/micro/node`, a v4 application leaves this to `serve()`.
