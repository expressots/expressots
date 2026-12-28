---
"@expressots/cli": patch
---

The report of `expressots upgrade` names what v5 does not have yet: `ETag`, and request bodies sent with `Content-Encoding`, which answer 400. Where v4 had CORS it also says that `OPTIONS` answers 200 with `Allow` in place of 204.
