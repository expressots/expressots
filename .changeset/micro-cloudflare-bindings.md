---
"@expressots/micro": minor
---

Cloudflare Workers on the fetch-native runtime, step 2 of RFC #947.

- `@expressots/micro/cloudflare`: typed tokens for KV, D1, R2 and Queue bindings, `cloudflareBindings<Env>()`, resolved per request with `servicesOf(ctx.env)`. The same tokens as `cloudflareBindings()` in `@expressots/adapter-express`, and an optional binding (`CACHE?: KVNamespace`) is accepted under `strictNullChecks`.
- `ctx.body()` reads at most 1 MiB, as the Cloudflare adapter does, and answers a larger body with 413: from its declared length before a byte is read, and as it streams when it declares none. `micro({ maxBodySize })` changes the limit.

The adapter's bindings acceptance suite, unchanged, passes inside workerd against a Worker built this way, with no `nodejs_compat` flag. `cloudflareAdapter` and the Cloudflare scaffold are unchanged.
