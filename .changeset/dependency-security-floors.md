---
"@expressots/cli": patch
"@expressots/adapter-express": patch
"@expressots/studio-agent": patch
---

Raise dependency versions to patched releases.

- `@expressots/cli`: `cross-spawn` 7.1.2 (command injection on Windows when
  spawning batch files) and `glob` 14.0.7.
- `@expressots/adapter-express`: `qs` ^6.16.1.
- `@expressots/studio-agent`: `glob` ^14.0.6.
