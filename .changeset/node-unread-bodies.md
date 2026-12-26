---
"@expressots/micro": patch
---

Four corrections for `serve()` and `toNodeHandler()` on Node, with light requests and with full ones:

- **Studio starts only where the application's environment is development.** That is the `environment` given to `micro()` or `createApp()`, else `NODE_ENV`, else what the platform says; it was `NODE_ENV` alone. `studio: true` still starts it in any environment.
- **A request's body that the handler leaves unread or cancels no longer holds up the connection.** Up to 256 KiB of it is read and dropped, and the next request on the connection is answered. With more left, the answer is sent, the connection is ended, and the client has time to read the answer while it still sends: a 413 arrives. A body over the limit is a 413 also when the request was copied with `clone()`. A stream the handler began to read and neither finished nor cancelled can still be read after the answer; up to 256 KiB of its rest is kept meanwhile, and the next request is answered. With more left, that request still waits for the reader, so cancel a stream you need no more of.
- A client that leaves before its body is there is no longer logged as an error. `requestLog()` shows such a request with status 400. What the handler throws is logged as before.
- A link-local peer (`fe80::1%eth0`) is answered when `trustProxy` is a list. Its zone is left out where addresses are compared, and stays in `clientAddress`. A list entry with a zone still stops the start, and the message now says to leave the zone out.
