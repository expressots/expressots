---
"@expressots/studio-agent": patch
---

A replay goes to the application on this machine, at the port the agent was given, the one that requests come in on (Express, Bun), or `PORT`. While none of them is known, nothing is sent, and the answer names the `appPort` option and the `PORT` variable.

If you create the agent yourself, pass `appPort`. Without it and without `PORT`, an agent on Express or Bun knows the port once a request has come in, so after a restart a stored exchange can be replayed after the first request, and the answer says so. On Deno one of the two settings is needed.
