---
"@expressots/cli": patch
---

A new project installs, builds and tests with Yarn 4, with one copy of `@expressots/core`.

- **One copy of core with Yarn 4.** A new application had two versions of `express`: the starter named 5.2.1, and `@expressots/adapter-express` got 5.3.0 from its range `^5.1.0`. `express` is a peer of `@expressots/core`, so Yarn 4 installed a copy of core for each, and the build stopped with "Types have separate declarations of a private property 'container'" (TS2322 in `src/app.ts`). The starters now name the adapter's range.
- **An existing application with Yarn 4 and this error:** keep all `@expressots/*` packages on one version, write `"express": "^5.1.0"` in `package.json`, and run `yarn install`.
- **`expressots new` with Yarn 2 or later** installs the project. It stopped at the option `--ignore-engines`, which only Yarn 1 has. It also writes `nodeLinker: node-modules` to `.yarnrc.yml`, unless the project has that file: with Yarn's Plug'n'Play, the tests of a new project do not run on Node 20 and 22.
- **When Yarn refuses a version that is younger than its `npmMinimalAgeGate`,** `expressots new` says what to do: wait until it is old enough, or list each package that Yarn names under `npmPreapprovedPackages` in `.yarnrc.yml`.
