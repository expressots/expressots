---
"@expressots/studio-agent": patch
"@expressots/studio": patch
---

A replay sends the request that was recorded. A form is sent as a form and text as that text, where both went out as JSON. `0`, `false`, `""`, `null` and a body with `GET` are sent too, and a request that came packed or in pieces can be replayed. The replay goes to the port the application listens on, with the recorded `Host`, so it also works behind a mapped port. It does not follow redirects and gives up after 30 seconds. A `multipart/form-data` request is refused with the reason, because its files are not recorded. "Copy as cURL" and "Copy as fetch()" write the body by the same rules. JSON that no parser read has its credentials blanked like parsed JSON.
