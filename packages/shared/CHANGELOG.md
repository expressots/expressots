# @expressots/shared

## 5.1.0

### Minor Changes

- Release v5.1.0

## 5.0.1

### Patch Changes

- e2bdcd1: The package contains its `CHANGELOG.md`, as the other packages do.
- Release v5.0.1

## 5.0.0

### Major Changes

- 3e014b1: How a v4 application starts, stops and protects itself.

  **Start**

  - The providers' `bootstrap()` runs before the port opens, and `postServerInitialization()` after, so no request meets a provider that is not ready. A provider that calls the application's own address in `bootstrap()` has to do that in `postServerInitialization()`.
  - A start that fails in `postServerInitialization()` closes the port. A `bootstrap()` that never settles under `getRequestListener()` ends the process with status 1 and names the provider.
  - `bootstrap()` logs environment errors (EXP4008). `listen()` alone follows `NODE_ENV=test`.

  **Stop**

  - SIGTERM and SIGINT finish the running requests, then run the shutdown hooks: 10 seconds together, or `bootstrap(App, { port, shutdown: { timeout: 30_000 } })`. Requests have 8 of the 10, so a request or a provider that hangs does not keep `serverShutdown()` from running, behind v5's `serve()` neither.
  - A second signal ends the process at once.

  **Production**

  - An error nobody handled answers a problem document, not Express's HTML page. `setErrorHandler()` still wins.
  - The banner and all log lines are JSON. `EXPRESSOTS_LOG=text` gives text.

  **Interceptors**

  - `@Interceptor({ priority })` always counts, unless the instance has a `priority` of its own, and the lowest number runs first. The order on a route with several interceptors can change.
  - A route that names an interceptor that cannot run stops the start (EXP4017).
  - On a route with a guard, `next.handle()` now settles when the guards and the handler are done, as it did on other routes. So `TimeoutInterceptor` answers 408 there too, and measured times are real. A header set after `next.handle()` is too late.
  - An error after an interceptor has answered, such as a guard's refusal after a 408, no longer closes the keep-alive connection.

  **Protections**

  - `security` in the overrides of `applyPreset()` is merged with the preset's. EXP4010 is no longer raised.
  - `security()` also looks for `helmet`, `cors` and `express-rate-limit` from the entry file.

  **Removed, as announced:** `setEngine()` (use `this.Middleware.render()`), the `AppFactory` tombstone, `logSlowCalls`, `logAllCalls` and `builtIn.timeout.defaultTimeout`, which had no effect.

  `initializePathResolution()` says when it has no effect, in an ES module application, and gives the `imports` for `package.json`.

- 7bcb713: Needs Node.js 22 or newer. A v4 application takes it at `^5.0.0` together with `@expressots/compat` and `@expressots/adapter-express` 5.

### Patch Changes

- Release v5.0.0

## 5.0.0-rc.2

### Major Changes

- Release v5.0.0-rc.2

## 5.0.0-rc.1

### Major Changes

- 3e014b1: How a v4 application starts, stops and protects itself.

  **Start**

  - The providers' `bootstrap()` runs before the port opens, and `postServerInitialization()` after, so no request meets a provider that is not ready. A provider that calls the application's own address in `bootstrap()` has to do that in `postServerInitialization()`.
  - A start that fails in `postServerInitialization()` closes the port. A `bootstrap()` that never settles under `getRequestListener()` ends the process with status 1 and names the provider.
  - `bootstrap()` logs environment errors (EXP4008). `listen()` alone follows `NODE_ENV=test`.

  **Stop**

  - SIGTERM and SIGINT finish the running requests, then run the shutdown hooks: 10 seconds together, or `bootstrap(App, { port, shutdown: { timeout: 30_000 } })`. Requests have 8 of the 10, so a request or a provider that hangs does not keep `serverShutdown()` from running, behind v5's `serve()` neither.
  - A second signal ends the process at once.

  **Production**

  - An error nobody handled answers a problem document, not Express's HTML page. `setErrorHandler()` still wins.
  - The banner and all log lines are JSON. `EXPRESSOTS_LOG=text` gives text.

  **Interceptors**

  - `@Interceptor({ priority })` always counts, unless the instance has a `priority` of its own, and the lowest number runs first. The order on a route with several interceptors can change.
  - A route that names an interceptor that cannot run stops the start (EXP4017).
  - On a route with a guard, `next.handle()` now settles when the guards and the handler are done, as it did on other routes. So `TimeoutInterceptor` answers 408 there too, and measured times are real. A header set after `next.handle()` is too late.
  - An error after an interceptor has answered, such as a guard's refusal after a 408, no longer closes the keep-alive connection.

  **Protections**

  - `security` in the overrides of `applyPreset()` is merged with the preset's. EXP4010 is no longer raised.
  - `security()` also looks for `helmet`, `cors` and `express-rate-limit` from the entry file.

  **Removed, as announced:** `setEngine()` (use `this.Middleware.render()`), the `AppFactory` tombstone, `logSlowCalls`, `logAllCalls` and `builtIn.timeout.defaultTimeout`, which had no effect.

  `initializePathResolution()` says when it has no effect, in an ES module application, and gives the `imports` for `package.json`.

- Release v5.0.0-rc.1
- 7bcb713: Needs Node.js 22 or newer. A v4 application takes it at `^5.0.0` together with `@expressots/compat` and `@expressots/adapter-express` 5.

## 4.6.4

### Patch Changes

- Release v4.6.4

## 4.6.3

### Patch Changes

- Release v4.6.3

## 4.6.2

### Patch Changes

- Release v4.6.2
- e67c224: With `debug: true`, `config()`, `configDotenv()` and `populate()` log which variables they set or overwrote, by name. The values are no longer part of the message.

## 4.6.1

### Patch Changes

- Release v4.6.1

## 4.6.0

### Minor Changes

- 0c2f48e: `expressots new <name> --preview -p <package manager>` scaffolds the v5 preview: an application on the v5 API from `@expressots/core/next`, with guards, events, Studio and an `AGENTS.md`. The interactive prompt offers it as "Application (v5 preview)". `--preview` cannot be combined with `-t`, `--target`, `--preset` or `--events`; each combination is refused with its reason before anything is written.

  In a project whose `expressots.config.ts` has `preview: "v5"` (new in `ExpressoConfig`), `expressots generate` keeps v4's commands, aliases and path forms and writes v5 code: `@controller` and `@GET`…`@DELETE` with schemas in the route's options, `@provideSingleton()` use cases and providers, `inject()` fields, zod DTOs, `createModule([...])`, `@onEvent` handlers and `Guard` objects. `g service` writes a route in a feature folder under `src/`, lists the controller in the feature's module, and adds a new module to `createApp([...])`. The route ends with the resource's name, so `billing/invoice` and `billing/payment` do not share a route. The CLI edits `app.ts` and module files only when it can read them, and prints the lines to add otherwise, or when another module of the same name is already listed. `g middleware` and `g config` are refused in a v5 project, with what to use instead. Projects without `preview` get v4 output, unchanged.

- v5 preview, expressots upgrade and six security fixes for v4

## 4.5.2

### Patch Changes

- ExpressoTS 4.5.2 fixes two things: console.error(err) in an application class prints the error and its stack again instead of {} (most visible in production with Express 5.3.0), and a validation error now names a key the schema doesn't allow in its field.

## 4.5.1

### Patch Changes

- `@expressots/micro` on AWS Lambda without `NODE_ENV` now answers errors as production, with no error messages or nearby routes leaked, matching core; and `cloudflareBindings<Env>()` in adapter-express accepts optional bindings under `strictNullChecks`.

## 4.5.0

### Minor Changes

- 4.5.0: a new fetch-native runtime, `@expressots/micro`, with typed Cloudflare bindings and a Node adapter. New Cloudflare Workers are built on it at 6 KiB, against about 202 KiB, with no `nodejs_compat`. Workers and Lambda with no `NODE_ENV` no longer send error details to clients. Existing applications are otherwise unchanged.

## 4.4.1

### Patch Changes

- Introspection and Route performance adjustments

## 4.4.0

### Minor Changes

- Errors that say what to change, check and inspect, one JSON error shape.

## 4.3.1

### Patch Changes

- Studio accepts local connections only and no longer records credentials.

## 4.3.0

### Minor Changes

- Release v4.3.0

## 4.2.1

### Patch Changes

- Release v4.2.1

## 4.2.0

### Minor Changes

- Cloudflare workers + small fixes on adapter

## 4.1.1

### Patch Changes

- Readme tags update

## 4.1.0

### Minor Changes

- Project monorepo & small fixes

## [4.0.0](https://github.com/expressots/shared/compare/v4.0.0-preview.3.4...v4.0.0) (2026-07-16)

Stable release.

### BREAKING CHANGES

- remove the `utils` module (`Compiler` and the chalk-based logger printers). The `Compiler` config loader now lives in `@expressots/cli` (`src/utils/compiler.ts`); the logger printers were never exported from the package barrel. The internal dotenv `log` helper moved to `src/env/logger.ts` and is unchanged.
- drop the `chalk` runtime dependency and the optional `ts-node` peer dependency; both were only used by the removed utils module.
- require Node.js `>=20.19.0` (was `>=20.18.0`).

### Build System

- enable `strictNullChecks` and `noImplicitAny`; remove unused `experimentalDecorators` / `emitDecoratorMetadata`; CJS build now compiles with `module: node16` / `moduleResolution: node16` and an explicit `rootDir`.

### Continuous Integrations

- remove the `pull_request_target` trigger from the build workflow.

### Bug Fixes

- resolve js-yaml advisory and remove clear-text logging of env values ([b56bc02](https://github.com/expressots/shared/commit/b56bc02))
- bump undici to 7.28.0 and regenerate `package-lock.json` with npm 10 to resolve Dependabot alerts ([ba875c4](https://github.com/expressots/shared/commit/ba875c4), [8c9b3d8](https://github.com/expressots/shared/commit/8c9b3d8))

### Tests

- cover `Pattern` enum and config vault fallback paths ([cb6fa84](https://github.com/expressots/shared/commit/cb6fa84))

## [4.0.0-preview.3.4](https://github.com/expressots/shared/compare/v4.0.0-preview.3.3...v4.0.0-preview.3.4) (2026-06-13)

- version-only release to keep the v4 preview bundle aligned across packages.

## [4.0.0-preview.3.3](https://github.com/expressots/shared/compare/4.0.0-preview.3.2...v4.0.0-preview.3.3) (2026-06-10)

- version-only release to keep the v4 preview bundle aligned across packages.

## [4.0.0-preview.3.2](https://github.com/expressots/shared/compare/v4.0.0-preview.3.1...4.0.0-preview.3.2) (2026-06-06)

### Build System

- add `prepublishOnly` guard (`scripts/release/guard-no-file-deps.mjs`) that blocks publishing with `file:` dependencies.

## [4.0.0-preview.3.1](https://github.com/expressots/shared/compare/v4.0.0-preview.3...v4.0.0-preview.3.1) (2026-06-06)

### Documentation

- refresh README badges and links.
- add GitHub issue templates (bug report, feature request, documentation, community ideas) and template chooser config.

### Continuous Integrations

- add ExpressoTS Project sync workflow.

## [4.0.0-preview.3](https://github.com/expressots/shared/compare/3.0.0...4.0.0-preview.3) (2026-05-25)

Part of the ExpressoTS **v4.0.0 preview bundle**. See the [v4.0.0 release notes](https://expresso-ts.com/docs/4.0.0/prologue/release) and the [upgrade guide](https://expresso-ts.com/docs/4.0.0/prologue/upgrade_guide) for the full picture.

### Features

- extend `ExpressoConfig` with `scaffoldSchematics` covering all v4 schematics (`controller`, `usecase`, `dto`, `module`, `provider`, `entity`, `middleware`, `interceptor`, `event`, `handler`, `guard`, `config`).
- add type-safe `Pattern` enum (regular `enum`, not `const enum`, so consumers compiling with `isolatedModules: true` such as Vite/Vitest/esbuild/SWC can import it).
- expose shared content-negotiation primitives consumed by `@expressots/core` formatters.
- add `Env.when(condition, value, fallback)` helper for environment-specific config resolution.
- publish dual ESM + CJS builds with subpath exports for both module systems.
- declare `engines.node: ">=20.18.0"`.

### Bug Fixes

- tighten the `IWebServer` / `IWebServerBuilder` typings so v4 adapters can declare their server contract without leaking Express types.
- `configDotenv()` is now safe to call with no arguments — null-guard added on `options.encoding` / `options.debug` (previously threw `TypeError: Cannot read properties of undefined`).

### Build System

- bump dev toolchain to TypeScript 5.5, ESLint 8.57, Jest 29.7, Prettier 3.5.

## [3.0.0](https://github.com/expressots/shared/compare/3.0.0-beta.3...3.0.0) (2024-12-04)

### Features

- refactor IWebServer interface, add IWebServerBuilder ([9a23fff](https://github.com/expressots/shared/commit/9a23fff1e7de8d3880ed90317ffde1037ef1947b))
- update initEnvironment method to return a Promise for better async handling ([6ae9525](https://github.com/expressots/shared/commit/6ae9525b5497dacf81c1861e467bf6e27421ad2e))

## [3.0.0](https://github.com/expressots/shared/compare/3.0.0-beta.3...3.0.0) (2024-12-03)

### Features

- refactor IWebServer interface, add IWebServerBuilder ([9a23fff](https://github.com/expressots/shared/commit/9a23fff1e7de8d3880ed90317ffde1037ef1947b))

## [3.0.0-beta.3](https://github.com/expressots/shared/compare/0.3.0...0.4.0) (2024-11-28)

### Features

- add close method to Server interface for graceful shutdown ([7d0cd8f](https://github.com/expressots/shared/commit/7d0cd8f1e05c5fed96e74b01dc715e5c7eb268d0))

## [0.3.0](https://github.com/expressots/shared/compare/0.2.0...0.3.0) (2024-11-24)

### Features

- add entryPoint property to ExpressoConfig interface ([324ac37](https://github.com/expressots/shared/commit/324ac37a7d407c491881998c6ed3288e04a0ae39))

## [0.2.0](https://github.com/expressots/shared/compare/0.1.0...0.2.0) (2024-11-16)

### Features

- add interfaces for console, middleware, and environment; update index exports ([30d7dbb](https://github.com/expressots/shared/commit/30d7dbb0c24af12e4537f626be816f2f5d8a81a0))

### Bug Fixes

- standardize quotes in middleware interface file ([6b3f045](https://github.com/expressots/shared/commit/6b3f0459c3ba0bf58d1de920335c6ef7dd438e32))

### Tests

- enhance coverage for configDotenv function and add edge case handling ([58612bd](https://github.com/expressots/shared/commit/58612bd0040b592133bac687cfb29b9c6ece2a94))

## 0.1.0 (2024-11-10)

### Features

- add compiler and package definitions ([8352e66](https://github.com/expressots/shared/commit/8352e663c1a3429c70bbf7588380fe92f547e0a9))
- add early ai unit test generation and code coverage ([7eb5f38](https://github.com/expressots/shared/commit/7eb5f380f6b49ce6316a9749daaa7311fda74f04))
- add env and compiler modules ([f93f6c3](https://github.com/expressots/shared/commit/f93f6c3a719d1a1129112bee4e5e9cf6e42ddd89))
- add global config interface ([cbe2e12](https://github.com/expressots/shared/commit/cbe2e127db006273e9049220fe3ed20b964d697b))
- change to beta version ([4e835ca](https://github.com/expressots/shared/commit/4e835ca58933336bc78d66fb42935bf4d02ec641))
- update readme to include badges ([5995b1a](https://github.com/expressots/shared/commit/5995b1a3eab1481aa4552ca76683c6b16ae0dc60))

### Bug Fixes

- add express config file for testing ([d7ae7e1](https://github.com/expressots/shared/commit/d7ae7e1d91a73965be89a9f96df4dfdbc67575d4))
- change dependency installation from npm ci to npm install in CI workflow ([6bc1ece](https://github.com/expressots/shared/commit/6bc1ece4da3c9aca717e769a8d2f615058652579))
- remove compiler load lib ([c8f6085](https://github.com/expressots/shared/commit/c8f6085ffdd2af524522174789cfe51203827bbb))
- reorder build and test steps in CI workflow; update Jest config to ignore specific paths ([4500863](https://github.com/expressots/shared/commit/45008637af232929c8c20df24c3cf4d6b56a082e))
- update CI workflow to use npm ci for dependency installation; refine Jest configs ([356c232](https://github.com/expressots/shared/commit/356c232bbfcf6bad7254ee0ab3417fd82f831a9f))
- update package.json to use exact version numbers for dependencies ([7cdd924](https://github.com/expressots/shared/commit/7cdd924b468af56ccf5bdfaa36b7cad82034e007))

### Code Refactoring

- remove unused env property from ExpressoConfig interface ([97663e8](https://github.com/expressots/shared/commit/97663e8a386ece45111eba0c2f8b66d1eb9c90af))

## 0.0.1 (2023-09-05)

### Bug Fixes

- testing commitlint ([0e78653](https://github.com/expressots/<<repo_name>>/commit/0e786539402f69fdca3fe5b684d850e523db7698))
