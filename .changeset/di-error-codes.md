---
"@expressots/core": patch
---

Two errors of the container get a code, who asked, the reason and the fix. The old sentences stay in the messages.

- `EXP1013` (new): "Ambiguous match found for serviceIdentifier". It lists the bindings that match, and says to remove all but one or to name them for `@named()`.
- `EXP1002`: "The number of constructor arguments in the derived class ... must be >= ...". It names the base class and the parameter that needs `@unmanaged()`. The title of `EXP1002` is now "Dependencies of a class cannot be read", which covers all its cases.
