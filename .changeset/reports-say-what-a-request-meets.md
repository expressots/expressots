---
"@expressots/cli": patch
---

`inspect` and `check` say who can call a route as a request finds it. `inspect` prints the guards that run on it, also where it is marked `{ public: true }`, and `public` only where none does. The number of public routes in both, and `public` in `check --json`, counts the routes no guard runs on, marked or not. `inspect --json` is unchanged: `public` of a route there is the mark.

`upgrade --help` names `--write`, the main help and `resources` say that `inspect` loads a v5 application, and the options and schematics that only v4 projects have are marked. `studio --help` says that `--src` has no effect.
