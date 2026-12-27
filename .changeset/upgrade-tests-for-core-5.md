---
"@expressots/cli": patch
---

`expressots upgrade` writes a test of v4 for core 5, so a project whose modules have all moved no longer keeps `@expressots/compat` for its tests alone. `setupExpressoTSMatchers()` goes where no test uses a matcher, and so do `autoCleanup: false` and `shutdown: true`. A test that uses more stays as it is, and the finding `v4-test` says what to write instead.

- `empty-get` blocks a GET that can return `null` through a promise of a library's own class, as Prisma's `findUnique()`. It moved without a finding, and an unknown id got 200 with `null` where v4 answered 404.
- A test that reads `container` or `port` of `createTestApp()` keeps `@expressots/compat`.
- `guard-status` says which anonymous callers got 403 with 4.x and with `@expressots/compat` 5.
- `express-middleware` says when `helmet` or `express-rate-limit` is not installed, since v4 goes without it then.
- `event-options` says that v5 has no `EventRecorder`, and `v4-test` what to do with a value a test makes itself, as a random secret.
