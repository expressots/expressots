---
"@expressots/cli": patch
---

`expressots openapi` in a v5 project writes how callers sign in, and lists 400 and 413 where they are answered. The limit and the scheme need `@expressots/core` of the same release; with an older one they are left as they were.

- Guarded routes have `security`, and the document one entry in `components.securitySchemes`: the scheme a 401 names, so the authenticator's `scheme`, or `bearer`. A scheme that is not registered at IANA, such as `Cookie`, is not written, and `x-guarded` marks the route as before.
- A POST, PUT, PATCH or DELETE without a `body` schema lists 400: it answers that to malformed JSON.
- With `createApp(..., { maxBodySize: 0 })`, a route that sets no limit of its own no longer lists 413.

`--fail-on-drift` reports these differences once for an existing v5 project (`POST /users: responses, security changed`). Run `expressots openapi` again and commit the document. A scheme you added by hand is still ignored by the check, but writing the document again replaces the file: add it again.
