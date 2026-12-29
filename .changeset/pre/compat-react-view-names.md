---
"@expressots/compat": patch
---

The React adapter loads the file whose name the view has, whatever characters are in it: `#`, `?` and `%` are part of the name. On Windows it can now load views that are ES modules.
