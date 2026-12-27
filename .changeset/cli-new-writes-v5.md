---
"@expressots/cli": major
---

**`expressots new <name>` writes a v5 project.** `--compat` writes a v4 one, on `@expressots/compat`; `-t`, `-s`, `-e` and `--target` need it. With `-p` nothing is asked. `--preview` is no longer needed.

- **Generators tell v4 from v5 by `package.json`:** with `@expressots/adapter-express` the project is v4, without it v5. `preview: "v5"` in `expressots.config.ts` still wins. In a project with neither the adapter nor `@expressots/core`, `generate` writes nothing and says why.
- `expressots dev` tells them apart the same way: it sets `NODE_ENV=development` in every v5 project where it is not set, with or without `preview: "v5"`.
- Generated v5 code imports from `@expressots/core` with core 5, and from `@expressots/core/next` with 4.6.
- **Removed: `expressots templates`.** `containerize`, `cicd` and `migrate` write their files without templates.
- **Removed: `containerize --preset dev`.** `expressots containerize docker development` writes an image to develop in.
- A v4 service from `generate service` imports its DTOs as types, so `expressots check` and `start` work with Bun, which failed with `Export named 'ICreateRequestDTO' not found`.
- **`new` and `create` copy only from the templates tag of their own version.** A prerelease without its tag took the branch `feature/v4.0`; now it fails like a release, names the tag and says what to do.
