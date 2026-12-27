---
"@expressots/core": patch
"@expressots/micro": patch
"@expressots/cli": patch
---

**A v5 application whose `NODE_ENV` is not set now runs as production**, on Node, Bun and Deno too, as it already did on Cloudflare Workers and AWS Lambda. If you run a v5 preview without `NODE_ENV`, you will see general error texts, JSON log lines and no development warnings, and Studio no longer starts by itself. To get the details back while you develop, set `NODE_ENV=development`, for example in `.env`.

- Only a written `development` or `test`, in `NODE_ENV` or in the `environment` option, shows details. An empty `NODE_ENV` counts as not set.
- Test runners that do not set `NODE_ENV`, such as `node --test` and `deno test`, see production's texts too, unless the test uses `createTestApp()`.
- `expressots dev` sets `development` for a v5 project when `NODE_ENV` is not set, and `expressots check` goes on naming unguarded routes.
- v4 applications (`@expressots/compat`, `@expressots/adapter-express`) keep their rule: not set is development.
