---
"@expressots/adapter-express": patch
"@expressots/cli": patch
---

A new project installs, builds and tests with Yarn 4, with one copy of `@expressots/core`.

- **One copy of core with Yarn 4.** A new application got a second copy below `@expressots/adapter-express`, and the build stopped with "Types have separate declarations of a private property 'container'" (TS2322 in `src/app.ts`). The adapter now names the optional peers of core (`zod`, `yup`, `class-validator`, `class-transformer`) as its own, and the starters list the adapter's range of `express`, `^5.1.0`. `@expressots/core` stays a dependency of the adapter.
- **An existing application with Yarn 4 and this error:** update all `@expressots/*` packages together, write `"express": "^5.1.0"` in `package.json`, and run `yarn install`.
- **`expressots new` with Yarn 2 or later** installs the project. It stopped at the option `--ignore-engines`, which only Yarn 1 has. It also writes `nodeLinker: node-modules` to `.yarnrc.yml`, unless the project has that file: with Yarn's Plug'n'Play, the tests of a new project do not run on Node 20 and 22.
- **When Yarn refuses a version that is less than a day old,** `expressots new` says what to do: wait a day, or add `@expressots/*` to `npmPreapprovedPackages` in `.yarnrc.yml`.
