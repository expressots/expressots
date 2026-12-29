---
"@expressots/adapter-express": patch
---

`ServiceProxy` describes its connection to the caller itself. The headers with which a service describes its own connection are no longer copied to the answer: `Connection` and the headers it names, `Keep-Alive`, `Proxy-Authenticate`, `Proxy-Connection`, `TE`, `Trailer` and `Upgrade`, as `Transfer-Encoding` was not before. The answers of a service that sends trailers arrive, without the trailers, and the caller's connection stays open for its next request whatever the service does with its own.
