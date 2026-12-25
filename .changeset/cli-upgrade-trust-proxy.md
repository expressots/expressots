---
"@expressots/cli": patch
---

`expressots upgrade` carries `this.setTrustProxy()` over to `trustProxy` of `serve()`, so v5 sees the same client address behind a proxy. It stopped at the call with `app-hook`.

- A call that is a statement of its own in `globalConfiguration()` or `configureServices()` moves with its value: a literal, `process.env`, or a `const` that a file exports. The last call counts, as in v4.
- Where a call is behind an `if`, in a loop, in a method or in another file, or a line before it can decide whether or with what it runs, `trust-proxy` blocks. One finding names all calls and what decides between them, and asks for one statement in place of all, which `upgrade` then moves. The step of such a line says to do that first. A value that means something else in `main.ts` blocks as well.
- While a module stays on v4, `App` keeps its call and `serve()` gets the option as well. Where the two differ, `trust-proxy` blocks.
- Express's own `app.set("trust proxy", …)` is `trust-proxy` too, and is not converted: it reads some `X-Forwarded-For` headers differently. The advice to move it to `bootstrap()` of a provider was wrong, since a provider has no Express application.
