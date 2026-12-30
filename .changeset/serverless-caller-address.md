---
"@expressots/adapter-express": patch
---

`req.ip`, `req.ips`, `req.protocol` and `req.secure` work behind `awsLambdaAdapter` and `cloudflareAdapter`, and so does `ServiceProxy`. They ended in a 500, or a 502 from the proxy, and so did `req.hostname` on a request with `X-Forwarded-Host`.

- On Lambda the address is `requestContext.identity.sourceIp` of the event. Behind an Application Load Balancer, which names no address there, `req.ip` is `undefined`. The protocol is `https` behind API Gateway and the listener's behind a load balancer.
- On Cloudflare the address is the header `cf-connecting-ip`, and the protocol that of the request's URL.
- `x-forwarded-for` counts only with Express's `trust proxy`, as on a server.
- `req.socket` has `remoteAddress` and `encrypted` there. It is no stream.

On Lambda `req.headers` has every name in lower case, as on a server. API Gateway's REST API hands the names on as the caller wrote them, so `req.get("authorization")`, `req.headers.cookie` and `req.hostname` were `undefined` there, and `ServiceProxy` left such headers out.

- The caller's spelling, such as `req.headers.Authorization`, still reads and writes the same value. It is not enumerable: `Object.keys()` and copies have the lower-case name only, and deleting a header takes the lower-case name.
- A name in two spellings counts as a repeated header, as in Node: the first `Authorization`, `Host` or `Content-Type`, cookies joined with `; `, most others with `, `.
- A JSON body is parsed whatever the spelling of `Content-Type`.

`express.json()`, `express.raw()`, `express.text()` and `express.urlencoded()` inside a router keep the body that the adapter has parsed, on Lambda and on Cloudflare. A request with `content-length` or `transfer-encoding` got no answer there. One of them on the application itself is still refused at startup, with the same message as before.
