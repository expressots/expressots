---
"@expressots/cli": patch
"@expressots/studio-agent": patch
"@expressots/mcp-server": patch
---

They find files with `glob` 15 instead of 14. The files found are the same. An installation has two packages fewer: `glob` no longer needs `minipass` and `lru-cache`.
