---
"@expressots/cli": minor
---

`expressots upgrade` names more of what would let a caller in that v4 refused:

- `auth-provider` quotes an `isAuthenticated()` that asks more than who the caller is, with the routes it decides about: v5 lets in every caller the `Authenticator` returns. The fix for a suspended caller is to return `undefined`, not a caller with no roles.
