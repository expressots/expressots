---
"@expressots/cli": patch
---

**`expressots dev` reads `.env` in a v5 project**, as the starter's `npm run dev` does. On Node a new project stopped with `EXP4008`, because its tokens are in that file. A variable already set in the shell wins, a missing file is no error, and a `NODE_ENV` in the file is kept. A change of `.env` does not restart the application: press Enter. A v4 project loads its files itself, as before.

`expressots prod` finds the build of a v5 project, `dist/main.js`; it looked for `dist/src/main.js`. It gives Node no `.env`: the platform sets the variables.
