---
"@expressots/studio": patch
"@expressots/studio-agent": patch
---

`expressots-studio clean` removes only the files Studio wrote, wherever `--db-path` points. Before, it removed the whole folder of `--db-path`: with `--db-path x.db` that was the project itself. It now lists what it removed, and what it left and why. The folder `.studio` goes only when it is empty afterwards. `coverage.json`, which you write yourself, stays, and so do symbolic links and files that are not Studio's. When `--db-path` names a folder, or a file cannot be removed, the command says what to do and exits with code 1.
