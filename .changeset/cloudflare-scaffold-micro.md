---
"@expressots/cli": minor
---

`expressots new` with the Cloudflare target generates a Worker built on `@expressots/micro`: handlers take the Fetch `Request` and `ctx` and return the response, and the default export is `{ fetch: app.handler }`. The Worker needs no `nodejs_compat` flag and builds to 6.1 KiB gzip, where the Express-based one was about 202 KiB. It depends on `@expressots/micro` alone, at the version of the release.

Gone with Express: the `iconv-lite` shim and its two aliases, the `nodejs_compat` flag, and Node's types in `tsconfig.json`, so a Node API used by mistake is a type error rather than a failure on workerd. `AGENTS.md` and the README describe the new API, and the generated test checks that a missing route is answered with a problem document.

Projects created before are unchanged: `micro()` and `cloudflareAdapter` in `@expressots/adapter-express` work as they did.
