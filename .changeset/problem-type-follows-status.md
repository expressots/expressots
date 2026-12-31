---
"@expressots/micro": patch
---

The `type` of a problem document follows its `status`, also for an error whose text is withheld: an unexpected error with status 404 is `…/errors/not-found`, no longer `…/errors/internal-server-error` beside the title "Not Found". A status without a page of its own, such as 429 or 503, is `about:blank`. The text stays withheld, `errorCode` stays `EXP2002`, and the error is logged as before. A client that told these errors by their `type` reads `errorCode` now.
