---
"@expressots/studio-agent": patch
"@expressots/studio": patch
---

Studio says why a body is not recorded, in the place of the body: it is binary, compressed, larger than 1 MiB or a stream, or the application did not parse it or read it as raw bytes. A replay of such a request is refused with that reason, and "Copy as cURL", "Copy as fetch()" and the snapshot name it. The comparison of a replay shows the reason too, and does not count that body as a difference. Exchanges of an earlier version stay as they are.

A request or response over 1 MiB whose body nobody reads to its end is recorded with its answer.
