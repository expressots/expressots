---
"@expressots/cli": minor
"@expressots/core": patch
---

`expressots upgrade --write` moves the modules that are ready to the v5 API; the others stay on v4, on the same port. Once all have moved, the application class becomes `createApp()`, `main.ts` starts it with `serve()`, a new `src/env.ts` loads `.env` first, and `package.json`, `tsconfig.json` and `expressots.config.ts` follow. An application with an authenticator denies by default, and each route v4 left open says `public: true`.

Each run changes all the files it names or none. The result must compile and pass `expressots check`, and every file must be committed in git first; if anything fails or stops it, each file goes back byte for byte. With a module still blocked it exits 1. It never runs `npm install`.

The report names three more things: `body-parsing` where v4 was not told to read bodies, `error-shape` for the members v4's problem documents had besides RFC 9457's, and v4's authenticator class once nothing uses it. The preset `production` is no longer said to send CORS headers, and `cors()` is left out where the `cors` package is not installed, since v4 sent none there either.

`llms.txt` of `@expressots/core` names `--write`.
