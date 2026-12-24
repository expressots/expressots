---
"@expressots/studio-agent": patch
---

A message from a Studio client that the agent cannot read gets an answer that says which field is wrong, and one that fails inside the agent gets an answer too: in the message the client waits for, such as `replay_result`, or else in `error`. The agent logs one line that names the message. `get_exchanges` and `search_exchanges` use their defaults for a `limit` or an `offset` that is no whole number, and list up to 1000 exchanges at a time.
