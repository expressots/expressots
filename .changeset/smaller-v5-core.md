---
"@expressots/core": patch
---

The v5 core (`@expressots/core/next`) is smaller, with the same behaviour: the start fills one container instead of listing the providers twice, and repeated code is written once. With the changes in `@expressots/micro`, the Worker of the bundle gate goes from 17.00 to 16.70 KiB gzip, and from 12.96 to 12.83 KiB when minified first.
