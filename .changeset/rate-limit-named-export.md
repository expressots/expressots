---
"@expressots/core": patch
---

The rate limit middleware uses the named `rateLimit` export of `express-rate-limit`, so starting or testing an application no longer prints `WRN_ERL_DEPRECATED_DEFAULT_EXPORT`.
