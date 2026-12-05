---
"@expressots/adapter-express": patch
---

`cloudflareBindings<Env>()` accepts an optional binding in a project compiled with `strictNullChecks`. With `CACHE?: KVNamespace` in `Env`, `bindings.kv("CACHE")` did not compile, because the binding's type includes `undefined`. The token's value type keeps the `undefined`, and a binding of the wrong kind is still rejected. Types only; nothing changes at runtime.
