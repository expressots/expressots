---
"@expressots/adapter-express": patch
---

The README's example of a v4 application behind a v5 one loads `.env` in `src/env.ts`, the first import of `main.ts`. It called `loadEnvSync()` below the imports, after `createApp()` had run.
