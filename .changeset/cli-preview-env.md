---
"@expressots/cli": minor
---

`expressots new --preview` writes the project's `.env` with a random `ADMIN_TOKEN` and `MEMBER_TOKEN`. The v5 preview template no longer accepts built-in tokens: it refuses to start until both are set to at least 32 bytes.
