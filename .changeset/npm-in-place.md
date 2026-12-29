---
"@expressots/adapter-express": patch
"@expressots/micro": patch
"@expressots/studio-agent": patch
"@expressots/cli": patch
---

A project installed on 4.6 moves to 5.0 with a plain `npm install`, with `node_modules` and the lock file in place. `npm install` stopped with `ERESOLVE` when the project had ExpressoTS Studio and only some of its packages moved: the optional peers between the adapter, `@expressots/studio-agent` and core refused 4.x, as did that of `@expressots/micro`. They accept it now. The adapter still needs core 5, and an adapter below 5 beside `@expressots/compat` 5 is still refused with `EXP4018`.

To try a release candidate in such a project with npm, set every `@expressots/*` package to it and run `npm install --legacy-peer-deps` once: the installed `@expressots/studio-agent` 4 accepts 5.0.0 and none of its candidates. `expressots upgrade --write` of a candidate prints that command.
