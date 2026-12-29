---
"@expressots/core": patch
"@expressots/compat": patch
"@expressots/adapter-express": patch
"@expressots/cli": patch
---

The fix of `EXP1012` works with npm too. In a v4 project that has `@expressots/core` 5 installed, a plain `npm install` keeps it after `package.json` names `npm:@expressots/compat@^5.0.0`, because npm compares versions only. The error, the compiler's message, `expressots check` and `expressots upgrade` now give npm's command beside the line: `npm install @expressots/core@npm:@expressots/compat@5`. For pnpm, Yarn and Bun the line and an install are enough, as before. Where `package.json` and the installed core differ, `expressots upgrade` names core in the install command for the same reason.

The CLI's README no longer promises that every registry token stays out of an image: keep the whole secret in a variable, and none in a comment.
