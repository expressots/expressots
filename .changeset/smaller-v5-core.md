---
"@expressots/core": patch
---

The v5 core (`@expressots/core/next`) does the same with less code: the start fills one container instead of listing the providers twice, and repeated code is written once. With everything else in this release, the Worker of the bundle gate goes from 16.90 to 16.89 KiB gzip, and from 12.90 to 12.95 KiB when minified first.
