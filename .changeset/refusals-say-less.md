---
"@expressots/core": patch
---

A 403 of the framework's guards says `Access denied`, and no longer names the role, the permission or the error behind it. `RequireRoles`, `RequirePermissions`, `RequirePolicy` and `RequireOwnership` write that to the log: `RoleGuard refused GET /reports: requires one of: admin`. A refusal is logged as a warning; a policy that throws, or a principal without `hasPermission()`, as an error.

A client or a test that compares the exact text of a 403 (`Requires one of: ...`, `Missing permission: ...`, `Permission check not available: ...`, `Policy evaluation failed`, `Policy evaluation error: ...`, `Not resource owner`) has to compare the status instead, or `Access denied`. A text your own guard gives with `GuardResult.deny(AppError.forbidden("..."))` is sent as before.
