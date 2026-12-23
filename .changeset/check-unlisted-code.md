---
"@expressots/cli": patch
"@expressots/core": patch
---

The warning of `expressots check` about a v5 controller in no module carries the code `EXP4002`, in the text and as `code` with `--json`. The code's description now covers v5 too: there the application starts, and the controller's routes answer 404.
