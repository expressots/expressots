<div align="center">
  <a href="https://expresso-ts.com">
    <img src="https://raw.githubusercontent.com/expressots/expressots/main/packages/core/media/expressots.png" alt="ExpressoTS" width="120">
  </a>

  <h1>@expressots/cli</h1>

  <p>Command-line tool for scaffolding, generating, and deploying ExpressoTS applications.</p>

  <p>
    <a href="https://www.npmjs.com/package/@expressots/cli"><img src="https://img.shields.io/npm/v/@expressots%2Fcli?style=flat-square&color=181717&logo=npm&logoColor=white" alt="npm"></a>
    <a href="https://github.com/expressots/expressots-cli/blob/main/LICENSE.md"><img src="https://img.shields.io/github/license/expressots/expressots-cli?style=flat-square&color=181717" alt="License"></a>
    <a href="https://discord.com/invite/PyPJfGK"><img src="https://img.shields.io/badge/Discord-join-5865F2?style=flat-square&logo=discord&logoColor=white" alt="Discord"></a>
    <a href="https://github.com/expressots/expressots/actions"><img src="https://img.shields.io/github/actions/workflow/status/expressots/expressots/ci.yml?branch=main&style=flat-square&logo=github&label=build" alt="Build"></a>
  </p>

  <p>
    <a href="https://doc.expresso-ts.com">Documentation</a> ·
    <a href="https://doc.expresso-ts.com/docs/cli/overview">CLI Reference</a> ·
    <a href="https://github.com/orgs/expressots/projects/5">Project Board</a> ·
    <a href="https://discord.com/invite/PyPJfGK">Community</a>
  </p>
</div>

---

## Install

```bash
npm i -g @expressots/cli
```

Or scaffold a project without a global install:

```bash
npx @expressots/cli new my-app
```

Note: scaffolding fetches templates from [expressots/templates](https://github.com/expressots/templates) at the git tag matching the CLI version (for example, CLI `4.0.0` clones the `v4.0.0` templates tag), so the CLI and its templates always move together.

## What This Package Does

The ExpressoTS CLI creates new projects, generates controllers, use-cases, providers, and modules, manages CI/CD pipelines, Docker and Kubernetes configs, and handles deployment workflows, all from the terminal.

## Quick Look

```bash
expressots new my-app
expressots new edge-api --template micro --package-manager pnpm --target cloudflare
expressots generate usecase user/create
expressots dev
```

Cloudflare Workers scaffolding is available for the micro template through the
explicit `--target cloudflare` flag.

### Runtime

`expressots dev` and `expressots prod` launch the app with Bun when the project
was created with Bun (a `bun.lock` is present) and the `bun` binary is
installed; otherwise they use Node (`tsx` in dev). Override per invocation with
`--runtime node|bun`, or for scripts and CI with `EXPRESSOTS_RUNTIME=node|bun`.
`expressots build` always compiles with `tsc`.

`expressots prod` starts the app with `NODE_ENV=production`, so the Studio agent
and other development features stay off. Another explicit value, such as
`NODE_ENV=staging`, is kept; `development` is not.

### Moving a v4 project to the v5 API

`expressots upgrade` reports which modules of a v4 project can move to
`@expressots/core/next`, what blocks the rest, and what each ready module
becomes, as a diff. It writes no file and runs none of the project's code. It
needs `@expressots/core` 4.6 or later.

```bash
expressots upgrade                        # every module
expressots upgrade UserModule             # one module; the others stay on v4
expressots upgrade --without rate-limit   # accept losing middleware v5 does not have
expressots upgrade --json                 # one JSON object, for CI and agents
```

Each finding has a rule, a place and a fix. `BLOCKED` keeps its module on v4;
most fixes are valid v4, so you can make them with your tests still passing.
`CHANGED` can move, and a caller may notice. In the JSON, `module` is `"*"` when
a finding concerns every module, and absent when it concerns none.

The diff covers injection, providers, modules, events and life cycle:

| v4                                                                                           | v5                                                                                                            |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `constructor(@inject(Users) private users: Users) {}`, `@inject(Users) private users: Users` | `private users = inject(Users)`                                                                               |
| `@provide(X)`                                                                                | `@provideSingleton()` if no field, constructor or injected class can keep a request's data, else `@provide()` |
| `CreateModule([…])`                                                                          | `createModule([…])`, with the event handlers v4 found by their import                                         |
| `@OnEvent(E)` and `IEventHandler`                                                            | `@onEvent(E)` and `EventHandler`, with v4's order written out                                                 |
| `IBootstrap`, `IShutdown`                                                                    | `Bootstrap`, `Shutdown`                                                                                       |

Routes, guards, interceptors and the application class are not rewritten yet.
The report names their files, so do not apply the diff to those on its own. A
module is ready only if the whole project, with the diff applied in memory, has
no new type error; otherwise `type-error` gives the v4 line and TypeScript's
message.

In the JSON, `changes` lists each file's `edits` as whole lines: `line` is the
v4 line, `old` what goes (empty where lines are only added before it), `new`
what comes. `unfinished` on a module lists the files `changes` leaves part v4.

Install the project's packages first: `unresolved-import` blocks every module
while an import leads nowhere, because `upgrade` reads types to find problems.

Exit status: `0` nothing is left to do by hand, `1` something is blocked, `2`
the command could not run.

## Documentation

For guides, API reference, architecture patterns, and examples visit **[doc.expresso-ts.com](https://doc.expresso-ts.com)**.

## Contributing

Welcome to the ExpressoTS community. See the [Contributing Guide](https://github.com/expressots/expressots/blob/main/CONTRIBUTING.md) for how to get involved.

## Support the project

- [GitHub Sponsors](https://github.com/sponsors/expressots)
- [Star the organization](https://github.com/expressots) on GitHub
- [Discord](https://discord.com/invite/PyPJfGK)
- [Report an issue](https://github.com/expressots/expressots-cli/issues)

## License

MIT. See [LICENSE](./LICENSE.md).
