---
"@expressots/adapter-express": patch
---

`req.ip`, `req.ips`, `req.protocol` and `req.secure` work behind `awsLambdaAdapter` and `cloudflareAdapter`, and so does `ServiceProxy`. They ended in a 500, or a 502 from the proxy, and so did `req.hostname` on a request with `X-Forwarded-Host`.

- On Lambda the address is `requestContext.identity.sourceIp` of the event. Behind an Application Load Balancer, which names no address there, `req.ip` is `undefined`. The protocol is `https` behind API Gateway and the listener's behind a load balancer.
- On Cloudflare the address is the header `cf-connecting-ip`, and the protocol that of the request's URL.
- `x-forwarded-for` counts only with Express's `trust proxy`, as on a server.
- `req.socket` has `remoteAddress` and `encrypted` there. It is no stream.
