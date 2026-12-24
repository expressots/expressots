---
"@expressots/cli": patch
"@expressots/core": patch
---

`expressots check`, `inspect` and `upgrade` tell the truth about a project that is on v4 and v5, and about one they cannot read.

- `check` covers both halves in one run, also with `--json`: `ok` is both, `v4` has the outcome of v4's half, and `error.half` says where a failure is. It exits with 1 if either fails. Before, it checked v5's half alone and passed when v4's was broken.
- `check` of a v4 project uses the `tsx` of the project, so a globally installed `expressots` works where `PATH` has none.
- `inspect` lists the routes still on v4 too, in the JSON as `v4.routes`, and names the v5 route that answers instead where there is one (`answeredBy`).
- `upgrade` no longer says "Every module is on v5 already" when it found no module: it says where it looked. For `expressots.config.ts`, `package.json` and `tsconfig.json` that do not parse it names the line. It exits with 2.
- A check run of `@expressots/core` reports the routes the application registered, as `served`, when `EXPRESSOTS_CHECK_ROUTES` is `1`: `inspect` sets it.
