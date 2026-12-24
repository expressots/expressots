---
"@expressots/core": patch
---

A development warning with `EXP1002` names a constructor parameter that is `undefined` only because the class it extends has `@unmanaged()` on its own parameter at that place. Nothing said so before. What the container passes does not change: the parameter stays `undefined` in 4.x, and ExpressoTS 5.0 will refuse it.

The warning is given once for each class and parameter, with who asked and the fix, and not in production. To end it, put `@inject()` on the parameter, or `@unmanaged()` if it is meant to be `undefined`, as in `constructor(size?: number)`.
