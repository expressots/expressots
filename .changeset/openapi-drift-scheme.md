---
"@expressots/cli": patch
---

`expressots openapi --fail-on-drift` in a v5 project tells when an authenticator changes to a scheme that is not registered at IANA, such as `Cookie`: `GET /users: security changed`. The committed document still named the old scheme, and the check passed. A scheme added by hand is still ignored, unless it is to the letter what the command writes (`bearerAuth`, `{ "type": "http", "scheme": "bearer" }`): give yours a name of its own.
