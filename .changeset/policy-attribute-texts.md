---
"@expressots/core": patch
---

The comments of `RequirePolicy()` say what a policy really gets. Nothing changes at run time.

- `resource.owner` is marked `@deprecated`: it was never filled, so a policy that compares it with `user.id`, as the old example did, refuses every owner. Use `RequireResourceOwner("id")`, which asks the principal's `isResourceOwner()`, or compare the owner in the service after it loads the resource.
- `user.roles` only ever contains `admin`, `moderator` and `user`. For another role use `RequireRole()`.
- The new example lets a department in during office hours (UTC).
