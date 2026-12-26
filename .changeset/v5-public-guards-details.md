---
"@expressots/core": patch
---

v5 says yes only where it is meant:

- `authenticate` that gives a promise as `details` is refused with `EXP4016`, as a returned error is: await what goes into `details`.
- A 401 that is thrown, as `new AppError("Expired", 401)` from `authenticate`, has `WWW-Authenticate` and `Cache-Control: no-store`, as every other 401 of an application that authenticates.
- `public` opens a route only when it is exactly `true`, so `describe()` says what runs.
- `EXP1009` finds two routes whose paths differ only in letter case: the router answers both with the first.
- `combineGuards()` without guards refuses, as `anyGuards()` does.
