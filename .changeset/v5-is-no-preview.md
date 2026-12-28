---
"@expressots/core": major
"@expressots/compat": major
"@expressots/cli": patch
"@expressots/micro": patch
"@expressots/adapter-express": patch
"@expressots/studio-agent": patch
---

v5 is no longer called a preview.

- **core, compat:** `FrameworkErrorCodeInfo` has no `preview` field any more, and no entry of `frameworkErrorCodes` carries it: every code is stable. Code that read `preview` can drop it.
- **core:** `llms.txt` lists every error code a v5 project can meet, with what to do about it.
- **cli:** `expressots check --help` says "v5 project". The v5 starter's `docs/agents.md` has the same list of codes, and the first command in its `AGENTS.md` also works in a project without the sample's `src/audit`.
- **micro, adapter-express, studio-agent:** the README files and a type's comment name `@expressots/core`, not `@expressots/core/next`.
