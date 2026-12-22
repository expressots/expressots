<div align="center">
  <a href="https://expresso-ts.com">
    <img src="https://raw.githubusercontent.com/expressots/expressots/main/packages/core/media/expressots.png" alt="ExpressoTS" width="120">
  </a>

  <h1>@expressots/core</h1>

  <p>A TypeScript + Node.js framework for building scalable, easy to read and maintain server-side applications.</p>

  <p>
    <a href="https://www.npmjs.com/package/@expressots/core"><img src="https://img.shields.io/npm/v/@expressots%2Fcore?style=flat-square&color=181717&logo=npm&logoColor=white" alt="npm"></a>
    <a href="https://github.com/expressots/expressots/blob/main/LICENSE.md"><img src="https://img.shields.io/github/license/expressots/expressots?style=flat-square&color=181717" alt="License"></a>
    <a href="https://discord.com/invite/PyPJfGK"><img src="https://img.shields.io/badge/Discord-join-5865F2?style=flat-square&logo=discord&logoColor=white" alt="Discord"></a>
    <a href="https://github.com/expressots/expressots/actions"><img src="https://img.shields.io/github/actions/workflow/status/expressots/expressots/ci.yml?branch=main&style=flat-square&logo=github&label=build" alt="Build"></a>
  </p>

  <p>
    <a href="https://doc.expresso-ts.com">Documentation</a> ·
    <a href="https://doc.expresso-ts.com/docs/core/first-steps">Getting Started</a> ·
    <a href="https://github.com/orgs/expressots/projects/5">Project Board</a> ·
    <a href="https://discord.com/invite/PyPJfGK">Community</a>
  </p>
</div>

---

## Install

```bash
npm i @expressots/core
```

## What This Package Does

ExpressoTS Core is the foundation of the framework. It provides dependency injection, routing, middleware orchestration, lifecycle hooks, interceptors, guards, error handling, and the application bootstrap. Everything needed to structure and run a server-side TypeScript application with minimal boilerplate.

## Quick Look

```typescript
import { bootstrap } from "@expressots/core";
import { App } from "./app";

void bootstrap(App);
```

## Requirements and Packaging

- Node.js 20.19.0 or newer.
- Ships dual builds: ESM (`import`) and CommonJS (`require`), selected automatically via conditional exports.
- Subpath entry points: `@expressots/core/testing`, `@expressots/core/di`, `@expressots/core/render`, `@expressots/core/path-resolver`.
- Validation is bring-your-own: `zod`, `yup`, and `class-validator` are optional peer dependencies. Install only the one you use; the matching adapter is detected at runtime.

## Testing Utilities

```typescript
import { createTestApp, type TestAppResult } from "@expressots/core/testing";

let test: TestAppResult;
beforeAll(async () => {
  test = await createTestApp(App, { autoCleanup: false });
});
afterAll(() => test.cleanup());

it("is healthy", async () => {
  await test.request.get("/health").expectStatus(200).execute();
});
```

It takes a v5 application too, `createTestApp(app)` with the `app` from `createApp()` in `@expressots/core/next` and no `autoCleanup` to turn off: the same requests and assertions, answered in process with no port. Each call makes a fresh application, so replace providers with `createTestApp(app, { mockProviders: [{ provide, useValue }] })`. A v5 `@POST` answers 200 unless its route names a `status`, where v4 answers 201, and every error is a problem document.

## Environment Variables (v5 preview)

`defineEnv()` checks the variables an application needs when it loads, and types them. The schema is any synchronous Standard Schema of an object: zod, valibot, arktype.

```typescript
// src/env.ts
import { defineEnv, token } from "@expressots/core/next";
import { z } from "zod";

export const env = defineEnv(
  z.object({
    DATABASE_URL: z.url(),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  }),
);
export const ENV = token<typeof env>("ENV");
```

- **A missing or wrong variable stops the start** with `EXP4008`, which names all of them at once. It never shows a value, nor the schema's own messages, which can repeat one.
- **An empty variable counts as missing**, as `PORT=` in a `.env` file: the default applies, or the start is refused. To accept an empty one, write `.default("")`.
- **Files are read by Node:** `node --env-file-if-exists=.env`.
- **In a class,** list `{ provide: ENV, useValue: env }` in a module and write `inject(ENV)`. A test replaces it: `createTestApp(app, { mockProviders: [{ provide: ENV, useValue }] })`.
- **On Workers,** pass the bindings: `import { env as bindings } from "cloudflare:workers"`, then `defineEnv(schema, bindings)`.

`app.describe()` gives a v5 application as data. `app.describe({ schemas: jsonSchemaOf })`, with `jsonSchemaOf` from `@expressots/core/next`, adds the JSON Schema of each route's `body`, `params`, `query` and `headers`: what the route accepts, from the schema's own Standard JSON Schema support (zod 4.6 has it). `"x-incomplete"` marks what JSON Schema cannot say. A bundle carries the converter only if it imports it. It holds the values written in the schemas, defaults included, so do not serve it if one of them is a secret. `expressots openapi` writes an OpenAPI 3.1 document from it.

## Documentation

For guides, API reference, architecture patterns, and examples visit **[doc.expresso-ts.com](https://doc.expresso-ts.com)**.

## Contributing

Welcome to the ExpressoTS community. See the [Contributing Guide](https://github.com/expressots/expressots/blob/main/CONTRIBUTING.md) for how to get involved.

## Support the project

- [GitHub Sponsors](https://github.com/sponsors/expressots)
- [Star the organization](https://github.com/expressots) on GitHub
- [Discord](https://discord.com/invite/PyPJfGK)
- [Report an issue](https://github.com/expressots/expressots/issues)

## License

MIT. See [LICENSE](./LICENSE.md).
