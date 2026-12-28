---
"@expressots/cli": minor
---

`npm test` of a new v5 project also builds the application, starts `src/main.ts` as production does, sends it two requests and stops it. The project's `AGENTS.md` shows how to write a guard.

`expressots containerize` leaves the folder of that build, `dist-test-*`, out of the image.
