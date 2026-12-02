---
"@expressots/core": patch
---

Documentation links lead to pages that exist.

Links in error messages, templates and READMEs pointed at
`https://expresso-ts.com/docs/…`, which answers 404 for every path. The
documentation is served from `https://doc.expresso-ts.com/docs/…`. Each link
now uses that host, and five that named a page which exists on neither were
repointed to the page that covers the subject (the `.env` and CI messages from
`bootstrap()` now lead to the environment section of the bootstrap page, for
example). Every resulting address was requested and answered 200.
