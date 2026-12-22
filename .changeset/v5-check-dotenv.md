---
"@expressots/cli": patch
---

`expressots check` and `expressots inspect` read a v5 preview project's `.env`, as its `dev` and `prod` scripts do. An `app.ts` that checks its environment variables when it is loaded failed `check` when a variable was only in `.env`, and passed with a wrong value there. The file is the one beside `expressots.config.ts`, also when the command runs in a subfolder; a variable already set in the shell wins. v4 projects keep v4's behaviour.
