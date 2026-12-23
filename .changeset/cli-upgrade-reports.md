---
"@expressots/cli": patch
---

Corrections to `expressots upgrade` from a second trial:

- A list of modules with comments no longer stops it with "two edits of src/app.ts overlap" when some modules stay on v4. Every comment is kept once.
