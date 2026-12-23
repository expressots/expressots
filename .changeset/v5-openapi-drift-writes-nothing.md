---
"@expressots/cli": patch
---

`expressots openapi --fail-on-drift` in a v5 preview project writes nothing, whether it passes or fails. When it passed it wrote the document again, and dropped what was added by hand, such as `servers`. v4 projects do not change.
