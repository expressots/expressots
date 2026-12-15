---
"@expressots/cli": minor
"@expressots/core": minor
---

`expressots check` and `expressots inspect` read a v5 preview application (`preview: "v5"` in `expressots.config.ts`). They load `src/app.ts`, or the file `--app` names, through a small loader run by `tsx` or Bun, and never run `main.ts`: nothing listens, Studio does not start, and no provider's `bootstrap()` runs. `check` prints one line with the modules, controllers, routes, public routes and providers, or the framework's error with its EXP code; `--json` gives one object. `inspect` prints the routes with what they validate, their guards and interceptors, the providers, modules, event handlers and the authenticator; `inspect --json` prints `describe()` unchanged. v4 projects keep v4's behaviour.

`createApp()` in `@expressots/core/next` stops with a new code, EXP1009, when two routes answer the same request: the same method and path, parameter names aside. The router kept both and served only the first, so the second's guards never ran.
