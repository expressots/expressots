---
"@expressots/compat": major
---

`@RequireRoles()` and `RoleGuard` answer a caller that is not authenticated with 401, `WWW-Authenticate: Bearer` and `Cache-Control: no-store`, where 4.x answered 403. A caller that is authenticated and lacks the role gets 403, as before. Neither answer names the role; the log does. A client that signs in again on 401 now does so on these routes too.
