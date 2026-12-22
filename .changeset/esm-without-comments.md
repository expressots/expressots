---
"@expressots/core": patch
"@expressots/micro": patch
"@expressots/auth": patch
---

The ESM files are published without comments, except the marks that bundlers and other tools read (`@__PURE__`, licence notices and the like). A v5 Worker that is not minified is 0.35 KiB smaller (gzip); a minified one is the same. The declarations keep their JSDoc, and the CommonJS files are unchanged.
