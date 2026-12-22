---
"@expressots/cli": minor
---

`expressots upgrade` keeps the empty answer of a route marked `@Http(204)` whose handler returns a value: the v5 route says `status: 204`, so data v4 kept back is not sent. It answered 200 with the value before, under `status-default`, which now names only PUT, PATCH and DELETE routes with no `@Http()`.

Where a project loses a rate limit or request logging, `express-middleware` and `middleware-dropped` name what v5 has for it: `rateLimit()` of `@expressots/micro/node`, for single routes such as sign-in, and `requestLog()` of `@expressots/micro/middleware`. Upgrade writes neither, and a rate limit still blocks until `--without` accepts its loss.

The report ends with the address of the page that explains each rule, and `--json` has it once as `docs`. Neither is there without findings.
