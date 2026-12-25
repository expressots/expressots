---
"@expressots/cli": patch
---

`expressots upgrade` carries `this.setTrustProxy()` over to `trustProxy` of `serve()`, so v5 sees the same client address behind a proxy. It stopped at the call with `app-hook`.

- It moves where the value is certain: the only `setTrustProxy` in the project, a plain statement directly in `globalConfiguration()` or `configureServices()`, with a value that is fixed in the source: a number, `false`, a list of strings in place, or a `const` that is such a number or `false`.
- Everything else is one `trust-proxy` finding, listed first: several calls, a call behind a condition or in a helper, and every value read at run time, such as from `process.env`. It names every use and says what to write. It suggests no value.
- While a module stays on v4, `App` keeps its call and `serve()` gets the option as well. If `serve()` already has another value than the call, `trust-proxy` blocks. If `App` has no call, a `trustProxy` you gave `serve()` stays as it is, without a finding, and counts for the modules that move.
- Express's own `app.set("trust proxy", …)` is `trust-proxy` too, and is not converted: it reads some `X-Forwarded-For` headers differently. The advice to move it to `bootstrap()` of a provider was wrong, since a provider has no Express application.
