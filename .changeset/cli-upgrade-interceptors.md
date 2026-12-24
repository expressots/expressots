---
"@expressots/cli": patch
---

`expressots upgrade` stops at a v4 interceptor that would answer differently in v5, and names two more differences.

- v5 gives an interceptor the handler's errors, which v4 never did. A `catch` around `next.handle()` that does not throw the same error again on every path, or calls `next.handle()` again, is now blocked with `express-interceptor`; it was only `changed`. One that ends in `throw error` stays `changed`. Also blocked: a second `next.handle()`, a `throw` after it, a `finally` block that is left with `return` or `throw`, and a change to the value it gives.
- The priority in `@Interceptor({ priority })` counts only where v4 counts it, which is where the project calls `setupInterceptorsForExpress()`. A `priority` field of the class always counts. Where the code does not say whether the call runs, and the order depends on it, the finding gives both orders.
- `auth-provider` says that `authenticate()` returns `undefined` for every caller whom v4's `isAuthenticated()` answered no for, with and without an `Authenticator` in the project.

`expressots check` names `getRequestListener()` where `main.ts` calls it only under a condition that the check run does not meet. It asked for `bootstrap()` or `listen()`.
