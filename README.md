<p align="center">
  <a href="https://expresso-ts.com/" target="blank"><img src="packages/core/media/expressots.png" width="120" alt="ExpressoTS Logo" /></a>
</p>

<p align="center">
  ExpressoTS — a modern, fast, lightweight Node.js web framework for building scalable server-side applications with TypeScript.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@expressots/core"><img src="https://img.shields.io/npm/v/@expressots/core.svg" alt="npm version" /></a>
  <a href="https://www.npmjs.com/package/@expressots/core"><img src="https://img.shields.io/npm/dm/@expressots/core.svg" alt="npm downloads" /></a>
  <a href="LICENSE.md"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="license" /></a>
</p>

# ExpressoTS Monorepo

This repository hosts the entire ExpressoTS framework: core, CLI, adapters, shared libraries, Studio, official templates, and examples.

📖 **Documentation:** [doc.expresso-ts.com](https://doc.expresso-ts.com) · **Website:** [expresso-ts.com](https://expresso-ts.com) · **Wiki:** [roadmap, architecture, benchmark, release process](https://github.com/expressots/expressots/wiki)

## Packages

| Package                                                | npm                                                                                      | Description                                                                                                     |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| [`packages/core`](packages/core)                       | [@expressots/core](https://www.npmjs.com/package/@expressots/core)                       | Framework core: DI container, providers, application lifecycle                                                  |
| [`packages/compat`](packages/compat)                   | — (not on npm yet)                                                                       | v4's core, which `@expressots/core` 4.x re-exports. In 5.0, a v4 project installs it under core's name          |
| [`packages/adapter-express`](packages/adapter-express) | [@expressots/adapter-express](https://www.npmjs.com/package/@expressots/adapter-express) | Express.js adapter: application classes, controllers, `micro()`, serverless adapters                            |
| [`packages/micro`](packages/micro)                     | [@expressots/micro](https://www.npmjs.com/package/@expressots/micro)                     | Fetch-native micro runtime for Node and Cloudflare Workers, with no Node.js dependency outside its Node adapter |
| [`packages/auth`](packages/auth)                       | — (not on npm yet)                                                                       | Sign in with Google, GitHub or OpenID Connect, for ExpressoTS 5                                                 |
| [`packages/cli`](packages/cli)                         | [@expressots/cli](https://www.npmjs.com/package/@expressots/cli)                         | CLI for scaffolding and managing projects (`expressots` / `ex`)                                                 |
| [`packages/shared`](packages/shared)                   | [@expressots/shared](https://www.npmjs.com/package/@expressots/shared)                   | Shared internals used across packages                                                                           |
| [`packages/boost-ts`](packages/boost-ts)               | [@expressots/boost-ts](https://www.npmjs.com/package/@expressots/boost-ts)               | Standalone TypeScript utility libraries (pattern matching, text utils)                                          |
| [`apps/studio`](apps/studio)                           | [@expressots/studio](https://www.npmjs.com/package/@expressots/studio)                   | ExpressoTS Studio — developer experience platform                                                               |
| [`apps/studio-agent`](apps/studio-agent)               | [@expressots/studio-agent](https://www.npmjs.com/package/@expressots/studio-agent)       | Studio runtime agent                                                                                            |
| [`apps/mcp-server`](apps/mcp-server)                   | — (private)                                                                              | MCP server for AI-assisted development                                                                          |
| [`templates`](templates)                               | —                                                                                        | Official project templates used by the CLI                                                                      |
| [`examples`](examples)                                 | —                                                                                        | Runnable example applications                                                                                   |

## Quickstart (users)

```bash
npm i -g @expressots/cli
ex new my-app
```

## Contributing (developers)

Requirements: Node.js >= 22.22.1 and [pnpm](https://pnpm.io). The packages run on every Node.js 22; the commit hook's `lint-staged` asks for 22.22.1.

```bash
git clone https://github.com/expressots/expressots.git
cd expressots
pnpm install
pnpm build
pnpm test
```

Common tasks are orchestrated with [Turborepo](https://turbo.build) from the repo root:

| Command          | What it does                                                                                  |
| ---------------- | --------------------------------------------------------------------------------------------- |
| `pnpm build`     | Build all packages in dependency order                                                        |
| `pnpm test`      | Run every package's test suite                                                                |
| `pnpm lint`      | Lint all packages                                                                             |
| `pnpm changeset` | Record a change for the next release ([Changesets](https://github.com/changesets/changesets)) |

See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE.md)
