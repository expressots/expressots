---
"@expressots/studio-agent": patch
"@expressots/studio": patch
---

A second application on the same machine says in one line that the Studio agent's port is taken, probably by another application's agent, and that `EXPRESSOTS_STUDIO_PORT` gives this one another port. It runs on without Studio, and its requests are not recorded or traced. The tries before that, for a restart by `tsx watch`, are made without a message. `expressots-studio start --standalone` names its option, `--agent-port`.
