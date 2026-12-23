---
"@expressots/core": patch
"@expressots/adapter-express": patch
---

`enablePreloading`, `enableCaching`, `scopeExtractors` and `defaultGuardPriority` of `setupAuthorization()` and `setupAuthorizationForExpress()` are deprecated: they never had any effect. In development one warning names those the application sets. Which requests are let in does not change.

Remove them. What does work:

- `enablePreloading`: load permissions in your AuthProvider's `getUser()`, and answer for them in the principal's `hasPermission()`.
- `enableCaching`: a result is cached only for a guard whose `@Guard()` says `cacheable: true`.
- `scopeExtractors`: bind your own `IScopeExtractor` before `setupAuthorizationForExpress()`.
- `defaultGuardPriority`: set `priority` in the `@Guard()` of each guard.
