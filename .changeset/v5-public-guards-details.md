---
"@expressots/core": major
---

For those who used the v5 preview of 4.6: `public` counts only when it is exactly `true`; any other value leaves the route guarded.

More about guards and callers in v5:

- `authenticate` that gives a promise as `details` is refused with `EXP4016`, as a returned error is: await what goes into `details`.
- A 401 that is thrown, as `new AppError("Expired", 401)` from `authenticate`, has `WWW-Authenticate` and `Cache-Control: no-store`, as every other 401 of an application that authenticates.
- `EXP1009` finds two routes whose paths differ only in letter case: the router answers both with the first.
- `combineGuards()` without guards refuses, as `anyGuards()` does.
