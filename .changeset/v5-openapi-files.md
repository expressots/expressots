---
"@expressots/cli": patch
---

`expressots openapi` in a v5 preview project describes a body with a file among its fields (`z.file()`, or a list of them) as `multipart/form-data`, not `application/json`. A route with a `maxBodySize` of its own lists the 413 problem document. For such routes `--fail-on-drift` reports a change until the document is written again.
