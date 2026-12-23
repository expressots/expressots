---
"@expressots/core": minor
---

`@expressots/core/next` exports `FrameworkError` and `errorTypeUriForStatus`, so a package built on the v5 preview reports its failures as the framework does. New preview codes: EXP1011 (sign-in is not configured), EXP2007 (sign-in refused) and EXP2008 (sign-in provider failed). They are for packages that sign users in; nothing in this release raises them. The v5 Worker's bundle does not grow.
