---
"@expressots/cli": patch
---

`expressots upgrade` rewrites `isAuthenticated()` in a v4 guard. It stopped at each one with `no-v5-form`.

- `await context.principal.isAuthenticated()` becomes `context.principal !== undefined`, and a negated one `=== undefined`. A destructured `principal` and a call returned without `await` are read too.
- The guard stays blocked, with what to do, where v5 could let in another caller: v4's method asks more than whether there is a caller, `upgrade` does not find or cannot read it, its answer is not awaited, or the guard reads the principal before it asked.
- A handler or a service that asks it is treated as before.
