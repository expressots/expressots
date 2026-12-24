---
"@expressots/studio-agent": patch
---

The fields of an `application/x-www-form-urlencoded` body are blanked like the parameters of a query: `user=ada&password=abc` is recorded and shown as `user=ada&password=[REDACTED]`. This applies to requests and responses, and to replays. Text fields of a `multipart/form-data` body that a parser put into `req.body` are treated by the same names. What an earlier version has recorded is cleaned when the agent starts.
