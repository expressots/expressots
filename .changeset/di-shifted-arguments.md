---
"@expressots/core": patch
---

The development warning `EXP1002` also names a constructor parameter that gets the argument of another one, because the class it extends has `@unmanaged()` on its own parameter. With `constructor(@unmanaged() size: number)` in the base class and `constructor(date: Date, clock: Clock)` in the class that extends it, the `Clock` arrives in `date` and `clock` is `undefined`. Nothing said so before.

What the container passes does not change in 4.x, and ExpressoTS 5.0 will refuse such a parameter. To correct it, put `@inject()` on the parameter that the warning names.
