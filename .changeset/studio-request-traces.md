---
"@expressots/studio-agent": patch
---

Studio records one trace for every incoming request, from Express and from a fetch handler, with recording on or off: method, path or route, status, duration, and the calls made while answering as child spans. Before, a request had no trace. Query strings, headers, cookies and bodies stay out of spans, a slow request is no longer split in two, a trace is stored with its recorded request, and the agent's own requests are not traced. An agent started again in the same process traces again. A recorded request's `traceId` is now the id of its trace, no longer the `x-trace-id` header.

Recording a request no longer waits for the disk on every write, so a request with the agent on is faster than before.

`@opentelemetry/core` is now a direct dependency. It was installed already.
