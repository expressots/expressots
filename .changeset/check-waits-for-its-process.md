---
"@expressots/cli": patch
---

`expressots check` answers only once the process it started has closed, also when the program could not be started or was stopped after its time. Before, it could go on working after its answer.
