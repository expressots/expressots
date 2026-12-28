---
"@expressots/cli": patch
---

The CLI says what is wrong with a call, a folder or an install, and the line that corrects it.

- It brings a TypeScript of its own (`^5.9.3`) and uses it where the project has none, or has TypeScript 7, which lacks the API that reads `expressots.config.ts`. `check`, `generate`, `build` and `openapi` ended with `Cannot read properties of undefined (reading 'fileExists')`. With TypeScript 7 in the project, `check` still finds the controllers that no module lists, and `upgrade` runs.
- `package.json` decides whether a project is on v4 or v5, not what is installed, so `check` answers `EXP4022` where npm kept `@expressots/compat` in the place of core 5.
- A misspelt option is named with the corrected call, and `generate` without a name says what to type.
- Packages that are not installed, a missing `expressots.config.ts`, and `prod` without a build each name their fix.
- `check` fails on a Node.js that is too old for the project, and names the lowest that works.
