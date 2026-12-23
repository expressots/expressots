---
"@expressots/cli": patch
---

`expressots upgrade` says the truth of a guard that returns `any`, now that v5 lets a caller in for `true` alone: v4 also let in for `1`, `"yes"` or a `GuardResult` that allows, so such a guard would refuse callers without a word. It still blocks, and the fix is to compare: `details.isStaff === true`. `details.isStaff as boolean` blocks too, since a cast changes nothing of what the field holds.
