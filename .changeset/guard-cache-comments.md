---
"@expressots/core": patch
---

The comments of `IGuardCache` and `GuardCache` say that a cache of your own has to implement `IGuardCache`. A class that extends `GuardCache` is taken for the built-in cache, and none of its methods is called. This is so since 4.6.0 and does not change in 4.x.
