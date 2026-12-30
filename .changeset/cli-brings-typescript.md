---
"@expressots/cli": patch
---

`check`, `build` and every other command that reads `expressots.config.ts` work where the CLI is installed alone or globally, and in a project with TypeScript 7. They ended with `Cannot read properties of undefined (reading 'fileExists')`, because npm installs TypeScript 7 there, which lacks the API that reads the file. The CLI now brings a TypeScript of its own (`^5.9.3`) and uses it where the one it finds lacks that API. Where that one works, nothing changes.
