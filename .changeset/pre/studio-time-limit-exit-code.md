---
"@expressots/studio-agent": patch
---

A coverage run or an "Apply fix" that the Studio agent ends at its time limit always has `exitCode: null`. When the process was gone at once, as on Windows, the result carried the exit code of being ended, such as 1, and read as if the command had failed by itself. An `npm audit` that is ended at its limit is now reported as "npm audit did not finish", and no longer as invalid JSON or with an exit code.
