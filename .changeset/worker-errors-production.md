---
"@expressots/core": patch
"@expressots/adapter-express": patch
"@expressots/cli": patch
---

A Cloudflare Worker with no `NODE_ENV` answers errors as production. A Worker has no `NODE_ENV` unless one is configured, and an unset one used to count as development, so a deployed `micro()` application sent an unexpected error's message, and with no error handler its stack trace too, to the client, and listed the routes close to a path that matched none.

- `isProductionEnvironment()` in `@expressots/core` decides it for everything an error response may tell: `NODE_ENV` when it is set, and production on Cloudflare Workers when it is not. Elsewhere an unset `NODE_ENV` is still development.
- To keep detailed errors under `wrangler dev`, set `NODE_ENV=development` in `.dev.vars`. `expressots new` with the Cloudflare target now writes that file, and keeps it out of git.
