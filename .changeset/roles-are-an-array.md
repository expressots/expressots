---
"@expressots/core": patch
---

fix(core): in a v5 application, roles that are no array count as none, and what authenticates, guards or answers may be typed as a `PromiseLike`

- An `Identity` whose `roles` is a string answered `principal.isInRole()` by searching inside it. `roles` that are no array now count as no roles, and in development the application says so once, naming the authenticator and the fix. If a provider of yours returns `roles: "admin"`, return `roles: ["admin"]`.
- `Authenticator.authenticate()` and a guard's `check()` accept a `PromiseLike` in their types, such as an ORM's query. Both were awaited already. Handlers and interceptors already accepted any value.
