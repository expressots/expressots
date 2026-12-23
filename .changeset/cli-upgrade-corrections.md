---
"@expressots/cli": minor
---

`expressots upgrade` keeps the empty answer of a route marked `@Http(204)`: the v5 route says `status: 204`, whatever the handler returns or declares, so data v4 kept back is not sent. It answered 200 with the value before, under `status-default`, which now names only PUT, PATCH and DELETE routes with no `@Http()`.

Where a project loses a rate limit or request logging, `express-middleware` and `middleware-dropped` name what v5 has for it: `rateLimit()` of `@expressots/micro/node`, for single routes such as sign-in, and `requestLog()` of `@expressots/micro/middleware`. Upgrade writes neither, and a rate limit still blocks until `--without` accepts its loss. For one on a single route, the finding says how to keep it until the v5 route has `middleware: [rateLimit()]`. With `--without helmet` or `cors`, the report names `secureHeaders()` and `cors()`, and `Middleware.add(cors())` no longer stops `upgrade` with an error.

The report ends with the address of the page that explains each rule, and `--json` has it once as `docs`. Neither is there without findings.
