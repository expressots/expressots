# ExpressoTS Application

A modern, type-safe Node.js backend powered by ExpressoTS v4.

This template is the recommended v4 starter for REST APIs. It is intentionally minimal: a bootstrap entry point, an `AppExpress` application class with all four lifecycle hooks stubbed out, a welcome controller, and a passing test suite. You grow it with the CLI generators.

What ships in the scaffold:

- `bootstrap()` entry in `src/main.ts`, after `src/env.ts` has loaded the env files with `loadEnvSync`.
- `src/app.ts` with the `AppExpress` lifecycle hooks (`globalConfiguration`, `configureServices`, `postServerInitialization`, `serverShutdown`) and a `/api` global route prefix.
- `src/app.controller.ts` with welcome and `/health` endpoints.
- Tests using `createTestApp` + `setupExpressoTSMatchers` with the fluent request DSL.
- TypeScript path aliases pre-declared for every v4 scaffold folder (`@useCases/*`, `@providers/*`, `@entities/*`, `@middleware/*`, `@interceptors/*`, `@events/*`, `@guards/*`, `@config/*`). The folders are created on demand by `expressots generate`.
- `expressots.config.ts` with the full `scaffoldSchematics` map so every generator knows where to place files.

Optional v4 features such as typed configuration (`defineConfig` + `Env.*`), interceptors, and the type-safe Event Bus are not pre-wired in this scaffold. Generate them with the CLI (`npx expressots g config`, `npx expressots g interceptor`, `npx expressots g event`) or see the docs linked below.

> Want the type-safe Event Bus example wired in from the start? Answer **Yes** to the "Include the type-safe Event Bus example?" prompt during `expressots new my-app --compat`, or run `expressots new my-app -p npm --compat --events` to get the **application-with-events** variant.

## Quick start

It needs Node.js 22.15 or newer.

```bash
# 1. Install dependencies
npm install

# 2. Copy the env template
cp .env.example .env

# 3. Run the dev server
npm run dev
```

Open <http://localhost:3000/api/> for the welcome payload, and <http://localhost:3000/api/health> for a basic health check.

## Project structure

```
src/
├── main.ts                            # Entry point: imports env.ts first, then bootstrap(App)
├── env.ts                             # loadEnvSync(): .env before any other file
├── app.ts                             # AppExpress class: container + lifecycle hooks
├── app.controller.ts                  # Welcome + /health controller
test/
└── app.controller.spec.ts             # createTestApp + fluent request + ExpressoTS matchers
expressots.config.ts                   # CLI configuration: opinionated layout, full scaffoldSchematics
tsconfig.json / tsconfig.build.json    # TypeScript + opinionated path aliases
jest.config.ts                         # Jest + alias mapping
```

## Scripts

| Script               | What it does                                                                  |
| -------------------- | ----------------------------------------------------------------------------- |
| `npm run dev`        | Dev server with hot reload (`expressots dev`).                                |
| `npm run build`      | Compiles to `dist/`; rewrites `@alias/*` imports to relative paths.           |
| `npm run prod`       | Runs the compiled output with `NODE_ENV=production`: no Studio agent.         |
| `npm test`           | Jest tests, one worker.                                                       |
| `npm run test:watch` | Jest in watch mode.                                                           |
| `npm run test:cov`   | Jest with coverage; same as `npm run coverage`.                               |
| `npm run lint`       | ESLint with auto-fix.                                                         |
| `npm run format`     | Prettier write.                                                               |
| `npm run studio`     | Launch [ExpressoTS Studio](https://doc.expresso-ts.com/docs/studio/overview). |

## Environment files

`src/env.ts` calls `loadEnvSync()` (no arguments, convention by default), and `main.ts` imports it first: a constant at the top of any file, as `const SECRET = process.env.JWT_SECRET`, sees the values. Keep it the first import, with an empty line after it, so that "organize imports" leaves it there. On every boot:

| `NODE_ENV`               | Files loaded, where present (the last one that sets a variable wins) |
| ------------------------ | -------------------------------------------------------------------- |
| `development` or not set | `.env`, `.env.local`, `.env.development.local`, `.env.development`   |
| `production`             | `.env`, `.env.local`, `.env.production.local`, `.env.production`     |
| `test`                   | `.env`, `.env.local`, `.env.test.local`, `.env.test`                 |

A value in a file also replaces a variable that is already set in the environment, except `NODE_ENV`: a variable set on the server does not take effect while a `.env` file there sets it too.

A `NODE_ENV` the process was started with wins over one in these files. Started without one, such as with a plain `node dist/src/main.js`, the application runs as in development: the Studio agent starts and records request bodies.

`.env.example` lists the variables the template reads. Copy it to `.env` and adjust. To override the file mapping, pass `loadEnvSync({ files: { production: ".env.prod" } })` in `src/env.ts`.

When you need typed, validated configuration on top of raw env vars, generate a config file (`npx expressots g config app`) and use `defineConfig` + `Env.*` from `@expressots/core`. See the [Configuration reference](https://doc.expresso-ts.com/docs/features/configuration).

## Scaffolding

Generate every v4 resource type from the CLI. The template's `expressots.config.ts` already declares the full `scaffoldSchematics` map, so each command knows where to place files.

```bash
# Full vertical slice (controller + usecase + DTO + module wiring)
npx expressots g service users/create post

# Individual schematics
npx expressots g controller users
npx expressots g usecase users/find
npx expressots g dto users/create
npx expressots g interceptor Timing --priority 5
npx expressots g event UserUpdated
npx expressots g handler EmailNotifier --event UserUpdated
npx expressots g guard Admin
npx expressots g config feature-flags
```

See [`expressots generate`](https://doc.expresso-ts.com/docs/cli/generate) for every schematic.

## Testing

Tests use `@expressots/core`'s built-in testing module (no separate `@expressots/testing` package):

```ts
import {
    createTestApp,
    setupExpressoTSMatchers,
    TestAppResult,
} from "@expressots/core/testing";
import { App } from "../src/app";

setupExpressoTSMatchers();

let testApp: TestAppResult;

beforeAll(async () => {
    testApp = await createTestApp(App, { autoCleanup: false });
});

afterAll(() => testApp.cleanup());

it("is healthy", () =>
    testApp.request
        .get("/api/health")
        .expectStatus(200)
        .expectBodyPath("status", "ok")
        .execute());
```

`cleanup()` stops the application as a signal does: it also runs your providers' `shutdown()` and `serverShutdown()`. A pool or timer they close does not keep Jest open, so `forceExit` is not needed.

See [Testing](https://doc.expresso-ts.com/docs/features/testing) for `mockProvider`, `loadTest`, `createTestDatabase`, `snapshotRequest`, and matchers.

## Studio

ExpressoTS Studio is enabled in development. Run:

```bash
npm run studio
```

The Studio UI opens at <http://localhost:3333> with the Status Dashboard, Architecture Map, Request Timeline, Live Logs, Error Inspector, Security view (supply-chain advisories with reachability scoring and one-click fixes), and API client. See [Studio Overview](https://doc.expresso-ts.com/docs/studio/overview).

## Endpoints

| Method | Path          | Description       |
| ------ | ------------- | ----------------- |
| `GET`  | `/api/`       | Welcome payload   |
| `GET`  | `/api/health` | Liveness + uptime |

## Learn more

- [ExpressoTS Documentation](https://doc.expresso-ts.com/)
- [CLI reference](https://doc.expresso-ts.com/docs/cli/overview)
- [Configuration](https://doc.expresso-ts.com/docs/features/configuration) · [Interceptors](https://doc.expresso-ts.com/docs/features/interceptors) · [Events](https://doc.expresso-ts.com/docs/features/events) · [Lifecycle](https://doc.expresso-ts.com/docs/core/lifecycle)
- [Studio](https://doc.expresso-ts.com/docs/studio/overview)
- [GitHub](https://github.com/expressots)
- [Discord](https://discord.gg/PyPJfGK)
