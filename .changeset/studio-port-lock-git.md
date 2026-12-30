---
"@expressots/studio-agent": patch
"@expressots/studio": patch
---

Studio stays out of the application's way, and says what really happened.

- **The port is taken:** the application starts without waiting. `start()` of the agent rejects at once instead of after about four seconds, and the log names the port and `EXPRESSOTS_STUDIO_PORT`, as before.
- **The database of recorded requests is locked,** for example by a second application in the same folder: the application's requests are answered as always. They got a 500. The log and Studio name the file and what helps, and recording goes on when the file is free.
- **Coverage of changed lines:** "Not a git repository" is only said of a folder that is none. A time limit, a git that cannot be started and any other refusal of git are named as what they are.
