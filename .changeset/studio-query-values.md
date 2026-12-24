---
"@expressots/studio-agent": patch
"@expressots/studio": patch
---

The values of query parameters such as `token` are blanked like those of bodies: `GET /reset?token=abc` is recorded and shown as `/reset?token=[REDACTED]`.

- The names are those of bodies, plus `sig`, `signature` and similar. `code`, `state` and `key` are blanked only when the value looks generated (16 characters or more, with a digit), so `?code=DE` stays readable. Names and empty values stay.
- It applies to the recorded address and query, and to addresses in headers (`Referer`, `Location`), in strings of a body (the `instance` of an error) and in captured log lines. `EXPRESSOTS_STUDIO_REDACT=false` turns it off.
- A replay leaves a blanked parameter out, as it does with headers.
- What an earlier version has recorded, traces included, is cleaned when the agent starts.
- "Copy as cURL" adds `--globoff` when the address has brackets, so `ids[]=1` and a blanked value work. An exported snapshot names the agent's address without its query.
