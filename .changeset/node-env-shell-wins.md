---
"@expressots/core": patch
---

A `NODE_ENV` the process was started with now wins over one in a `.env` file, in `loadEnvSync()` and `bootstrap({ envFileConfig })`. Before, the `NODE_ENV=development` of a copied `.env.example` turned a production start into a development one. A `NODE_ENV` in a file still applies when the process was started without one.
