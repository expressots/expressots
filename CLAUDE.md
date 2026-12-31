# ExpressoTS: instructions for coding agents

pnpm + Turborepo monorepo. Packages: `packages/{core,compat,micro,auth,cli,shared,adapter-express,boost-ts}`, apps: `apps/{studio,studio-agent,mcp-server}`, starters: `templates/`, RFCs: `docs/rfcs/`.

## The five tests (every change, no exceptions)

ExpressoTS aims to be the framework developers and AI agents pick first. Every design and implementation choice must pass all five tests. If two tests conflict, say so in the PR and state which one won and why:

1. **Speed.** Measure it; don't assume it. Hot paths have no needless allocations, no `await` on synchronous results, no `#private` fields (core's CJS build targets ES2021, so they compile to WeakMaps, about 1 µs per request; use symbol keys), and no per-request closures that could be built once at `createApp()`.
2. **Performance against competitors** (Hono, Fastify, Express, NestJS). A guarded route on v5 must stay at or below Hono. Look at how they solve the same problem before designing.
3. **Token efficiency.** Fewer concepts per task, short `AGENTS.md`, and code an agent can write right the first time. A new concept or option must remove more tokens than it costs. The benchmark (expressots/benchmark) measures this.
4. **AI awareness.** Every failure names its fix: a `FrameworkError` with an `EXPnnnn` code, `requestedBy`, `why` and `fix`. Fail at `createApp()` (eager wiring checks), not at the first request. Keep `describe()`, `check`, `inspect`, Studio, `llms.txt` and the template `AGENTS.md` true to the code.
5. **Security.**
   - Deny by default.
   - Auth state is synchronous data, never a promise someone can forget to await.
   - 401 sends `WWW-Authenticate`. Refusals send `Cache-Control: no-store` and never leak role names.
   - Ownership is checked in services, after validation.
   - No new runtime dependency without a strong reason.

Do not port v4 behaviour just because it exists. Review your own design the way a principal architect at a large company would, before you build it.

## `main` is 5.0

- `@expressots/core` is v5: `src/index.ts` re-exports `src/next`, and `./next` is the same module. Its only runtime dependency is `@expressots/micro`.
- `@expressots/compat` is v4's API. A v4 project installs it as `"@expressots/core": "npm:@expressots/compat@…"`; the v4 templates and examples do. `@expressots/adapter-express` and `@expressots/shared` go to `^5.0.0` with it: an adapter below 5 brings a second core, which compat and `check` refuse with EXP4018. It depends on core under the name `@expressots/core-v5`, and takes `FrameworkError` and the error codes from `@expressots/core-v5/diagnostics`.
- `pnpm test:one-line` proves that one line with npm, pnpm, Yarn and Bun (after `pnpm build`).
- 4.6 lives on the branch `4.x`. The plan of 5.0 is `docs/design/expressots-5.md`.

## v5

- Plan: `docs/rfcs/2026-12-05-v5-decorator-first-api.md`, section "What 4.6.0 has to build". Items 1 to 6 and 8 are done. Item 7 (`expressots upgrade`) is being built from `docs/design/expressots-upgrade.md`; its section 7 records the maintainer's decisions.
- **Names.** Use v4's names with v4's meanings. Never reuse a NestJS identifier (`@UseGuards`, `canActivate`, `ExecutionContext`, …). The API:
  - `@controller`, `@GET`…`@DELETE`;
  - `@provide`, `@provideSingleton`, `@provideTransient`, `inject()`;
  - `createModule`, `combineModules`, `createApp(modules, opts)`;
  - `requireAuth`, `requireRoles`, `Authenticator`, `Guard {name, check}`;
  - `@onEvent`, `AppError(message, status)`, `StatusCode`.

  Case rules: callables are camelCase, types are PascalCase with no `I` prefix, files are kebab-case plus a role suffix.

- The handler gets one object: `{ body, params, query, headers, cookies, principal, request, env }`.
- **Boundary.** `src/next` may import only `../diagnostics/{framework-error,error-codes}.js` and `../error/error-type.js`; ESLint enforces this. It must run on workerd without `nodejs_compat`.
- **Decorators run in two modes.** Core's `test` runs Jest twice: legacy decorators, then standard decorators via `jest.next-standard.config.ts`. Every decorator is tested in both modes.
- **Bundle gate.** The v5 Worker must stay within 17 KiB gzip and 13 KiB minified. It is now 16.91 KiB gzip and 12.99 KiB minified, which leaves 96 and 9 bytes:
  - measure every change with `pnpm measure` in `packages/micro/test/workerd`, after building `@expressots/core...`;
  - mark module-level factory calls `/* @__PURE__ */`;
  - if a change does not fit, stop and report it rather than raising the limit.
- **New error codes:**
  - add an entry in `packages/core/src/diagnostics/error-codes.ts`;
  - a code a v5 project can meet gets a row in `packages/core/llms.txt` and in the v5 template's `docs/agents.md`; one a v4 project can meet, in `packages/compat/llms.txt` and the v4 templates' `AGENTS.md`;
  - a code of one API only goes in the list of the other's test: `v4Only` in `packages/core/src/entries.spec.ts`, `v5Only` in `packages/compat/src/llms.spec.ts`;
  - build type URIs only through `src/error/error-type.ts`.
- `projectApi()` in `packages/cli/src/utils/project-api.ts` tells v4 from v5 by `package.json`: `@expressots/adapter-express` means v4; `@expressots/core` without it v5, unless that is 4.x or compat. `preview: "v5"` in `expressots.config.ts` wins over both: projects from 4.6 have it, and `upgrade` writes it for a project on both. CLI v5 code lives in `packages/cli/src/generate/utils/v5-cmd.ts`, `src/utils/v5-wiring.ts` and `src/check/v5-loader.ts`.

## Every change ships with

- Tests: unit tests and, where behaviour changed, an end-to-end run against `templates/starter`.
- A changeset (`.changeset/*.md`) for any published package.
- Docs for any public API change, in the same piece of work, never batched for later:
  - the docs site (repo expressots/expresso-site-doc; v5 pages go in both `docs/` and `versioned_docs/version-5.0.0/`, pages of 4.x in `versioned_docs/version-4.0.0/`);
  - package READMEs;
  - `llms.txt`;
  - the template `AGENTS.md` (what every change needs, at most 6,000 characters) or its `docs/agents.md` (the rest).

  If you can't reach the docs repo, write the docs change into your report.

## Commands

```
pnpm install --frozen-lockfile
pnpm build                      # turbo; or pnpm --filter "@expressots/core..." build
pnpm --dir packages/core test   # both decorator modes
pnpm --dir packages/compat test # v4's API; build core first
pnpm test:one-line              # a v4 project with the alias; build first
pnpm --dir packages/core lint   # includes the Node-free tsconfig.next-neutral.json check
pnpm --dir packages/cli test
pnpm --dir packages/micro test
```

Use absolute paths, or `pnpm --dir`, when several shell commands run at once. A stray `cd` once overwrote the root `pnpm-workspace.yaml`.

## Rules

- Commit work on your own branch with Conventional Commits; commitlint enforces them.
- **Never:**
  - force-push or rewrite pushed history;
  - merge a PR;
  - publish to npm;
  - push tags;
  - edit releases, the wiki or benchmark results.

  The maintainer does all of these.

- Never run code from an outside contributor's PR without reading its full diff first.
- Never dismiss a security, CodeQL or Dependabot alert. Fix the cause or report it.
  - Prettier reflows under `apps/` can bring back dismissed CodeQL alerts: commit the formatting on its own first.
  - CodeQL's `js/missing-rate-limiting` flags any called name containing `auth`, `login` or `verify` that is reachable from an Express handler.
- Never commit secrets or `.env` files.
- Don't raise a size, speed or coverage limit to make a check pass. Report it instead.
- In the PR or report, say what was measured: speed in µs, bundle in KiB and tokens, with before and after.
