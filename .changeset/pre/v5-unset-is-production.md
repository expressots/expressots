---
"@expressots/core": major
"@expressots/micro": major
"@expressots/cli": patch
---

**A v5 application whose `NODE_ENV` is not set now runs as production**, on Node, Bun and Deno too, as it already did on Cloudflare Workers and AWS Lambda. If you run v5 without `NODE_ENV`, you see general error texts, JSON log lines and no development warnings, and Studio does not start by itself. To get the details back while you develop, set `NODE_ENV=development`, for example in `.env`.

- Only a written `development` or `test`, in `NODE_ENV` or in the `environment` option, shows details. An empty `NODE_ENV` counts as not set.
- Test runners that do not set `NODE_ENV`, such as `node --test` and `deno test`, see production's texts too, unless the test uses `createTestApp()`.
- `expressots dev` sets `development` for a v5 project when `NODE_ENV` is not set, and `expressots check` goes on naming unguarded routes.
- v4 applications (`@expressots/compat`, `@expressots/adapter-express`) keep their rule: not set is development.
