---
"@expressots/cli": patch
---

`expressots upgrade` carries `this.setTrustProxy()` over to `trustProxy` of `serve()`, so v5 sees the same client address behind a proxy. It stopped at the call with `app-hook`.

- It moves where the value is certain: the only `setTrustProxy` in the project, a plain statement directly in `globalConfiguration()` or `configureServices()`, with a number, `false`, a list of strings in place, a `const` that is such a number or `false`, or a short expression of `process.env.X`.
- Everything else is one `trust-proxy` finding, listed first: several calls, a call behind a condition or in a helper, shared lists, properties, functions, or a `process.env` that the project writes to. It names every use and asks for one plain statement, which `upgrade` then moves. It suggests no value.
- While a module stays on v4, `App` keeps its call and `serve()` gets the option as well. Where the two differ, `trust-proxy` blocks.
- Express's own `app.set("trust proxy", …)` is `trust-proxy` too, and is not converted: it reads some `X-Forwarded-For` headers differently. The advice to move it to `bootstrap()` of a provider was wrong, since a provider has no Express application.
