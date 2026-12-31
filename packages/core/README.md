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
    <a href="https://doc.expresso-ts.com/docs/intro">Getting Started</a> ·
    <a href="https://github.com/orgs/expressots/projects/5">Project Board</a> ·
    <a href="https://discord.com/invite/PyPJfGK">Community</a>
  </p>
</div>

---

## Install

```bash
npm i @expressots/core @expressots/micro
```

**On ExpressoTS v4?** Its API is in [`@expressots/compat`](https://www.npmjs.com/package/@expressots/compat). In `package.json`, set `"@expressots/core": "npm:@expressots/compat@^5.0.0"`, and `@expressots/adapter-express` and `@expressots/shared` to `^5.0.0`, and install (with npm: `npm install @expressots/core@npm:@expressots/compat@5`, as a plain `npm install` keeps an installed core 5). No import changes. Without the first, the compiler names all three where `bootstrap`, `AppContainer`, `CreateModule` or `loadEnvSync` is used, and a call throws `EXP1012`.

## What This Package Does

ExpressoTS Core is the foundation of the framework: controllers and routes, dependency injection, modules, guards, authentication, interceptors, events and errors, for Node.js, Bun, Deno, Cloudflare Workers and AWS Lambda. It has one dependency, `@expressots/micro`.

## Quick Look

```typescript
import { controller, createApp, createModule, GET } from "@expressots/core";
import { serve } from "@expressots/micro/node";

@controller("/hello")
class HelloController {
  @GET("/:name")
  hello({ params }: { params: Record<string, string> }) {
    return { hello: params.name };
  }
}

const app = createApp([createModule([HelloController])]);
serve(app, { port: 3000 });
```

The first route that matches answers, so list literal paths before parameters. `createApp()` stops with `EXP1009` when an earlier route takes every request of a later one. `expressots generate` puts a new route in the right place.

## Requirements and Packaging

- Node.js 22 or newer.
- Ships dual builds: ESM (`import`) and CommonJS (`require`), selected automatically via conditional exports.
- Entry points: `@expressots/core` and `@expressots/core/testing`. `@expressots/core/next`, the name of the 4.x preview, is the same module as the root.
- Validation is bring-your-own: any Standard Schema, such as zod, valibot or arktype.
- `llms.txt` in this package describes the API for coding agents.

## Testing Utilities

```typescript
import { createTestApp, type TestAppResult } from "@expressots/core/testing";
import { app } from "./app";

let test: TestAppResult;
beforeAll(async () => {
  test = await createTestApp(app);
});
afterAll(() => test.cleanup());

it("is healthy", async () => {
  await test.request.get("/health").expectStatus(200).execute();
});
```

`.execute()` sends the request; `await` alone does not. `cleanup()` throws `EXP1015` when a request has expectations and was never sent, and names it with its line, so a forgotten `.execute()` fails the test file. It puts `process.env` back first, and test applications can close in any order.

`app` is what `createApp()` returned. Requests are answered in process with no port, from the client address 127.0.0.1. Each call makes a fresh application, so replace providers with `createTestApp(app, { mockProviders: [{ provide, useValue }] })`. A `@POST` answers 200 unless its route names a `status`, and every error is a problem document.

## Environment Variables

`defineEnv()` checks the variables an application needs when it loads, and types them. The schema is any synchronous Standard Schema of an object: zod, valibot, arktype.

```typescript
// src/env.ts
import { defineEnv, token } from "@expressots/core";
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
- **`defineEnv()` reads no file.** `expressots dev` and Bun read `.env`. Node, also under `expressots prod`, does only with `node --env-file-if-exists=.env`.
- **In a class,** list `{ provide: ENV, useValue: env }` in a module and write `inject(ENV)`. A test replaces it: `createTestApp(app, { mockProviders: [{ provide: ENV, useValue }] })`.
- **Without `NODE_ENV` an application runs as production,** on every runtime: general error texts, JSON logs, no Studio. Set `NODE_ENV=development` to see details.
- **On Workers,** pass the bindings: `import { env as bindings } from "cloudflare:workers"`, then `defineEnv(schema, bindings)`.

## Who Is Calling

`authenticate` says who is calling, on routes with guards. It is a class whose `authenticate(request, env)` gives the caller, or `undefined` for none, at once or as a promise:

```typescript
@provideSingleton()
export class KeyAuth implements Authenticator<User> {
  private readonly users = inject(UserRepository);

  authenticate(request: Request): Identity<User> | undefined {
    const user = this.users.byKey(request.headers.get("x-api-key") ?? "");
    return user && { details: user, roles: user.roles };
  }
}

export const app = createApp([UserModule], {
  guards: [requireAuth()], // every route, unless it is marked `public: true`
  authenticate: KeyAuth,
});
```

- **No caller is a 401** that names the scheme `Bearer`. For another one, the class has `readonly scheme = "ApiKey"`.
- **An object without `details` is a 500** (`EXP4016`): return `{ details, roles }`, not the user itself. So are `details` that are a promise: `await` them. So is an error you return: throw it. A thrown `AppError` with status 401 gets the same `WWW-Authenticate` and `Cache-Control: no-store` as a guard's 401. A thrown 403, as `new AppError("Not yours", 403)` after an ownership check in a service, gets `Cache-Control: no-store`, as a guard's 403 does.
- **A plain function stops the start** (`EXP1007`), as does a class without that method. Releases 4.6.1 to 4.6.4 took a function: move its body into the class.

## The Application as Data

`app.describe()` gives a v5 application as data: its routes and providers, its `prefix`, `maxBodySize` and `authenticator`, and the `scheme` a 401 names. `app.describe({ schemas: jsonSchemaOf })`, with `jsonSchemaOf` from `@expressots/core`, adds the JSON Schema of each route's `body`, `params`, `query` and `headers`: what the route accepts, from the schema's own Standard JSON Schema support (zod 4.6 has it). `"x-incomplete"` marks what JSON Schema cannot say. A bundle carries the converter only if it imports it. It holds the values written in the schemas, defaults included, so do not serve it if one of them is a secret. `expressots openapi` writes an OpenAPI 3.1 document from it.

## Uploads and Cookies

A route reads a body of up to 1 MiB, or `createApp()`'s `maxBodySize`. `maxBodySize` on a route replaces that limit, larger or smaller, in whole bytes above 0. `0` is for the application alone, and means no limit; any other value that is not a whole number, such as `NaN` from an unset variable, stops the start (`EXP4006`):

```typescript
@POST("/avatar", { maxBodySize: 5 * 1024 * 1024, guards: [requireAuth()] })
upload({ body }: { body: unknown }) {
  const { file } = (body ?? {}) as { file?: unknown }; // a multipart form field
  // It can also be text, a list of what was sent under that name, or missing
  if (!(file instanceof File)) throw new AppError("Send one file as `file`", 400);
  return { size: file.size };
}
```

- **A misspelled option stops the start too**, on any route, controller or `createApp()`: `guard` for `guards` is `EXP4006`, not an open route.
- **Over the limit is 413.** A declared length is refused before a byte is read; without one, bytes are counted as they arrive. Guards run first, so a refused caller is answered with no byte of the body read.
- **A `File`'s `type` is what its sender wrote.** To send an upload back, return a `Response` with a type of your own: [how](https://github.com/expressots/expressots/tree/main/packages/micro#an-application).
- **The body is held in memory whole.** For large files, let the client upload to your storage with a signed URL.
- **A middleware of `createApp()` that reads the body** reads it under the application's limit: a body over that is refused on every route, and a route's smaller limit is applied after. A route's own `middleware` has the route's limit, but runs before the guards: do not read the body there on a guarded upload.

A request that a schema refuses is answered with 400 (`EXP3003`), and `errors` names each field. **At most 100 errors are listed**, for all parts of the request together; with more, `detail` says "More than 100 validation errors". The schema still reads the whole body, so a smaller `maxBodySize` on a route keeps that work small.

`cookie(name, value, options?)` returns the text of one `Set-Cookie` header, `HttpOnly`, `Secure`, `SameSite=Lax` and `Path=/` unless told otherwise. The handler's `cookies` reads the value back as it was written:

```typescript
import { cookie } from "@expressots/core";

// One, kept for a day (maxAge is in seconds)
return Response.json(user, {
  headers: { "set-cookie": cookie("theme", "dark", { maxAge: 86400 }) },
});
// Two
return Response.json(user, {
  headers: [
    ["set-cookie", cookie("theme", "dark")],
    ["set-cookie", cookie("lang", "en")],
  ],
});
// Remove one, with the path and domain it was set with
return new Response(null, {
  status: 204,
  headers: { "set-cookie": cookie("theme", "", { maxAge: 0 }) },
});
```

- **It does not sign or encrypt:** whoever has the cookie can read and change it. For a session use [`@expressots/auth`](https://www.npmjs.com/package/@expressots/auth), or put only a random id in the cookie (`crypto.randomUUID()`), keep the rest on the server and look it up in your `Authenticator`.
- **What a browser would drop in silence is an error here** (EXP4006, with the fix and never the value): a name that is no token, more than 4096 bytes, `sameSite: "none"` or `partitioned` without `secure`, a broken `__Host-` or `__Secure-` rule.
- **`Secure` on `http://localhost`:** Chrome and Firefox accept it there; Safari may not, and none does on another plain-HTTP address. Develop over HTTPS, or make it a variable that is on unless set: `COOKIE_SECURE: z.stringbool().default(true)` in `defineEnv()`, `COOKIE_SECURE=false` in your own `.env`, and `cookie(name, value, { secure: env.COOKIE_SECURE })`. Nothing turns it off by itself.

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
