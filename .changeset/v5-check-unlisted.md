---
"@expressots/cli": minor
---

`expressots check` in a v5 preview project warns of a controller that no module lists, also when no file imports it. It names the class, the file and the fix, and under `warnings` with `--json`; the check still passes, because the project may hold another application. Two controllers that share a class name are now counted as two.
