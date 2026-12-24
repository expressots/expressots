---
"@expressots/cli": patch
---

`expressots openapi` in a v5 project lists 413 on every route that can answer it: a POST, PUT, PATCH or DELETE, and a GET with a `body` schema. The body limit is 1 MiB where nobody sets one, but 413 was listed only where the route had its own `maxBodySize`, and there also on a GET that reads no body.

`--fail-on-drift` reports this difference once for an existing v5 project (`POST /users: responses changed`). Run `expressots openapi` again and commit the document.
