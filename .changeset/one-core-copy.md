---
"@expressots/adapter-express": patch
"@expressots/core": patch
"@expressots/cli": patch
---

A new project installs, builds and tests with npm, pnpm, Yarn 1, Yarn 4 and bun, and has one copy of `@expressots/core`.

- **`@expressots/adapter-express` has `@expressots/core` as a peer dependency**, no longer as a dependency. With Yarn 4 a new application got a second copy below the adapter, and the build stopped with "Types have separate declarations of a private property 'container'" (TS2322 in `src/app.ts`). Nothing to change in a project that lists `@expressots/core`, as every starter does.
- **Update all `@expressots/*` packages together.** When only the adapter is updated, npm stops and names `@expressots/core` (ERESOLVE), pnpm 12 and Yarn warn. Before, all of them installed a second copy without a word.
- **A project that does not list `@expressots/core`** gets it from npm and bun, as before. With pnpm and Yarn it has to be listed: such a project did not build before either.
- **`@expressots/core` passes on the optional peer `@expressots/studio-agent`** of `@expressots/micro`, so a v5 preview project has one copy of `@expressots/micro` with Yarn's Plug'n'Play too.
- **`expressots new` with Yarn 2 or later** installs the project. It stopped at the option `--ignore-engines`, which only Yarn 1 has.
- **Yarn's Plug'n'Play:** the starters list `jest-util`, which `ts-jest` needs, and `yarn test` runs on Node 24. In an existing project: `yarn add --dev jest-util@30.2.0`, the version of your `jest`. On Node 20 and 22, set `nodeLinker: node-modules` in `.yarnrc.yml`.
