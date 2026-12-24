---
"@expressots/studio-agent": patch
---

Studio blanks more names, by one rule for headers, bodies, queries and forms. A name that ends in `token` counts (`inviteToken`, `verification_token`), and so do `otp` and `hmac`; `ticket` does when its value looks generated. The names that so far counted only in queries (`signature`, `sig`, and `code`, `state` and `key` with a generated value) now apply to bodies and headers too.

Tokens for pages and sync (`pageToken`, `next_token`, `continuationToken`, `syncToken`) and amounts (`max_tokens`, `totalTokens`, `tokenCount`, `costPerToken`) stay readable. A value looks generated when it has 16 characters or more without a space, with a digit, so a sentence stays readable. An empty value stays empty. What an earlier version has recorded is cleaned when the agent starts.
