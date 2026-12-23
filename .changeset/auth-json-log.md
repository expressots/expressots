---
"@expressots/auth": patch
"@expressots/core": patch
---

A failed sign-in of `@expressots/auth` is one line of JSON in the log in production, as other unexpected errors are. The line holds the error, and never the request's query, where the code is. It follows the application's `environment`: the one given to `createApp()`, else `NODE_ENV`.
