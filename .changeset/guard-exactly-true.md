---
"@expressots/core": patch
---

In the v5 preview, a guard lets a request through only if its `check` gives exactly `true`, or a promise of it. Until now any truthy value did, so a guard that returned an object, such as v4's `GuardResult` or `{ allowed: false }` typed as `any`, let everyone in. Anything but `true` is now the usual refusal, 401 or 403, in a list of guards, in `combineGuards()` and in `anyGuards()`.

A promise that is not an instance of the global `Promise`, from another realm or library, is now awaited in a list of guards, as `combineGuards()` and `anyGuards()` already did.
