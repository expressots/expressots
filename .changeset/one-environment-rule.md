---
"@expressots/micro": patch
"@expressots/core": patch
---

`createApp()` from `@expressots/core/next` and `micro()` decide the environment by one rule: `environment` when given, else `NODE_ENV`, else production on AWS Lambda and Cloudflare Workers and development elsewhere. `createApp()` took an unset `NODE_ENV` for development on both.

A v5 application whose `bootstrap()` failed answered 503 with the error's message, which may quote a connection string, on a Lambda function with no `NODE_ENV`. It now sends the message only when `environment` or `NODE_ENV` says `"development"`; the log has the error everywhere.
