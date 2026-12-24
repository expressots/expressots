---
"@expressots/core": patch
---

A constructor parameter without `@inject()` is no longer `undefined` without an error when the class it extends has `@unmanaged()` on its own parameter at that place. The container read the base class's mark as if it were the provider's. It now injects by the parameter's type, or fails with `EXP1002`, which names the parameter and the fix. A class without a constructor still uses the constructor and the marks of the class it extends, and an `@inject()` of the base class still counts for `constructor(repo) { super(repo) }`.

If a parameter of yours was meant to stay `undefined`, as in `constructor(size?: number)`, put `@unmanaged()` on it.
