---
"@expressots/cli": patch
---

`expressots openapi` in a folder with no application writes nothing, exits with 1 and says what is missing. Until now it wrote a document without routes and exited with 0, also with `--fail-on-drift`, and it could install `@expressots/studio` there.

An application without routes still gets its document.
