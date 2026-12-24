---
"@expressots/core": patch
---

A constructor parameter without `@inject()` could be `undefined`, and nothing said so, when the class it extends has `@unmanaged()` on its own parameters: the container read the mark of the base class as if it were the provider's. The parameter is now injected when its type names something that is bound. When it does not, as in `constructor(size?: number)`, or when the container cannot build it, the parameter stays `undefined` and the application starts as before. A development warning with `EXP1002` names the parameter and the fix, once. ExpressoTS 5.0 will refuse it.

To end the warning, put `@inject()` on the parameter, or `@unmanaged()` if it is meant to be `undefined`. A class without a constructor still uses the constructor and the marks of the class it extends, and an `@inject()` of the base class still counts for `constructor(repo) { super(repo) }`.
