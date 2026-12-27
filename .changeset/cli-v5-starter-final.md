---
"@expressots/cli": minor
---

**The starter of `expressots new` is ExpressoTS 5's, no longer a preview.** It imports everything from `@expressots/core`, and its `expressots.config.ts` has no `preview: "v5"`. A project that has the line works as before.

- `expressots check` knows a v5 project by its `package.json`, as `generate`, `inspect`, `openapi`, `llms` and `dev` do.
- `expressots new` ends with what to look at: `npm run dev`, `npm run studio`, the demo users' tokens in `.env`, and the README, with the commands of the project's package manager.
- `expressots dev` no longer leaves an empty `dist`.
