---
"@expressots/studio": patch
---

Studio's page connects to the port given with `--agent-port`, also with `--standalone`. Before, it always called port 3334. A stored agent URL of this machine takes the new port and keeps its token; the URL of another machine stays. A port that is not a whole number from 1 to 65535 stops the start with a message.
