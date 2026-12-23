---
"@expressots/adapter-express": patch
---

Security: middleware grouped with `combine()` or `sequence()` continues only when each one calls `next()`, as Express does. An async middleware in a group that neither calls `next()` nor sends a response now leaves the request unanswered: call `next()` to continue.
