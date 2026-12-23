import { loadEnvSync } from "@expressots/core";

// `main.ts` imports this file first, so every file it loads after it sees `.env`
// and the files of NODE_ENV, also in a constant at its top:
// `const SECRET = process.env.JWT_SECRET;`. Tests import `app.ts` and load none.
loadEnvSync();
