# ExpressoTS 5 starter

An application on ExpressoTS 5, from `@expressots/core`. It keeps v4's shape and names (controllers, use cases, providers, DTOs, `createModule`, `@provide`, `@onEvent`, `AppError`) and shows what 5 adds:

- one object for the handler, typed by the route's schemas;
- deny-by-default guards with a typed principal;
- standard decorators, with no `reflect-metadata`;
- the same code on Node and on [Cloudflare Workers](#on-cloudflare-workers);
- ExpressoTS Studio, drawn from the application's own data.

## Run it

It needs Node.js 22.15 or newer.

```sh
npm install          # `expressots new` has done this, and written .env
npm run dev          # http://localhost:3000/api, with the Studio agent
npm run studio       # in a second terminal: ExpressoTS Studio on http://localhost:3333
```

The demo authenticator accepts two Bearer tokens from `.env`:

| Variable       | Caller | Roles         |
| -------------- | ------ | ------------- |
| `ADMIN_TOKEN`  | Ada    | admin, member |
| `MEMBER_TOKEN` | Bo     | member        |

`expressots new` writes `.env` with two random tokens. If you copied the template by hand, write it yourself:

```sh
printf 'PORT=3000\nADMIN_TOKEN=%s\nMEMBER_TOKEN=%s\n' "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > .env
```

The application refuses to start while a token is missing or shorter than 32 bytes, or both are the same (`src/env.ts`). In production, set both in the environment, and never commit them.

## Try it

```sh
set -a; . ./.env; set +a   # exports ADMIN_TOKEN and MEMBER_TOKEN, for the calls below
curl localhost:3000/api/health                                    # 200: public
curl -i localhost:3000/api/users                                  # 401 + WWW-Authenticate: deny by default
curl -X POST localhost:3000/api/users -H "authorization: Bearer $MEMBER_TOKEN" \
     -H 'content-type: application/json' -d '{"name":"Grace","email":"grace@example.com"}'   # 201
curl -X POST localhost:3000/api/users -H "authorization: Bearer $MEMBER_TOKEN" \
     -H 'content-type: application/json' -d '{"name":"A","email":"nope","role":"x"}'        # 400, each field named
curl -i -X DELETE localhost:3000/api/users/1 -H "authorization: Bearer $MEMBER_TOKEN"     # 403: admin only
curl localhost:3000/api/admin/audit -H "authorization: Bearer $ADMIN_TOKEN"              # the event's audit trail
curl localhost:3000/api/admin/metrics -H "authorization: Bearer $ADMIN_TOKEN"            # the interceptor's timings
```

## What to look at

| File                                | What it shows                                                                                                                                  |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app.ts`                        | `createApp()` with the modules, the authenticator, deny-by-default guards, and an interceptor for every route                                  |
| `src/env.ts`                        | `defineEnv()`: the environment variables the application needs, checked and typed; it does not start when one is missing or wrong              |
| `src/users/user.controller.ts`      | `@controller`, `@GET`/`@POST`/`@DELETE` with schemas and guards; the handler's one object; `principal` typed by the route's guard; typed roles |
| `src/users/create-user.usecase.ts`  | A use case, because it does more than call the repository: it stores the user and publishes an event, whose handlers it does not wait for      |
| `src/users/user.dto.ts`             | The DTOs: zod schemas and the types they give                                                                                                  |
| `src/users/user.repository.ts`      | A repository, bound by `@provideSingleton()`: no module lists it. The controller calls it; the `User` type stands here                         |
| `src/users/user.module.ts`          | `createModule([...])`: the controllers and event handlers                                                                                      |
| `src/audit/user-created.handler.ts` | `@onEvent(UserCreated)` with `handle(event)`                                                                                                   |
| `src/audit/admin.controller.ts`     | Guards for a whole controller                                                                                                                  |
| `src/auth/token.authenticator.ts`   | An authenticator: who is calling, once per request, only on guarded routes                                                                     |
| `src/auth/roles.ts`                 | `defineRoles`: `Roles.require("admni")` does not compile                                                                                       |
| `src/common/timing.interceptor.ts`  | An interceptor that injects a provider                                                                                                         |
| `src/health.controller.ts`          | `public: true`: the one route open without a token                                                                                             |
| `test/app.spec.ts`                  | Tests with `createTestApp(app)`: no server, no port                                                                                            |
| `test/built/`                       | Builds the application, starts `src/main.ts` as production does, sends two requests and stops it                                               |

A route's options stand in a `const`, and `Input<typeof …>` makes the handler's type of them. Write a type that does not fit its route, for example `{ params: { id: string } }` on `GET /users/:id`, and the compiler stops with `TS1241`. In a route with no guard of its own, `principal` can be `undefined` and its `details` are `unknown`, so `principal.roles` does not compile either.

**Scopes, as in v4.** `@provide()` makes an instance per request; `@provideSingleton()` makes one for the application, which suits use cases, repositories and providers that keep no per-request state. A controller lives once per application unless it injects something made per request, and is then frozen: keep a caller's data in the handler, not on `this`. A field that holds a mutable array, object, `Map` or `Set` stops the start (EXP1010).

## In Studio

Open http://localhost:3333 while `npm run dev` runs:

- **Routes:** every route with its guards and interceptors, and which are public.
- **Requests:** each call recorded with its response, with tokens and secrets redacted.
- **Map:** controllers, use cases, providers, modules, the event handler, and who needs whom, drawn from `app.describe()` rather than by reading the source.

## Scripts

| Script                           | What it does                                                                                                             |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `npm run dev`                    | Runs `src/main.ts` with reload and `NODE_ENV=development`                                                                |
| `npm run build` / `npm run prod` | Compiles to `dist/` and runs it with `NODE_ENV=production`: no Studio agent                                              |
| `npm test`                       | Runs `npm run check`, then the tests, also of the built application. In CI, set the variables of `src/env.ts`            |
| `npm run studio`                 | Starts the Studio UI                                                                                                     |
| `npm run check`                  | Loads the app without starting it; reports wiring mistakes with their EXP code. In CI, set the variables of `src/env.ts` |
| `npm run inspect`                | Lists routes, guards, public routes, providers and modules                                                               |

With Bun, use `bun run test`: `bun test` skips the script, and with it the check.

`npm run dev` sets `NODE_ENV=development`, unless your shell or `.env` sets another value. In development, errors say what failed and the Studio agent records request bodies.

Started another way, such as `node dist/main.js`, an application without `NODE_ENV` runs as in production. Never copy a `NODE_ENV=development` to a server.

`npm run prod` reads `.env`; `expressots prod` does not on Node, while Bun reads it by itself.

## On Cloudflare Workers

`src/` runs on Workers as it is, with no `nodejs_compat`; `src/main.ts` is the one file a Worker does not load. Add two files beside `package.json`:

```ts
// worker.ts
import { env } from "cloudflare:workers";

// src/env.ts reads process.env, which a Worker has only with nodejs_compat.
(globalThis as { process?: object }).process ??= { env };
// Imported after that line, not at the top, where it would run first.
const { app } = await import("./src/app");

export default { fetch: app.handler };
```

```toml
# wrangler.toml
name = "my-app"
main = "worker.ts"
compatibility_date = "2026-07-29"
```

Then run it with the same tokens. `.dev.vars` is wrangler's `.env`; never commit it.

```sh
cp .env .dev.vars
npx wrangler dev     # http://localhost:8787/api
```

To deploy, set both tokens with `npx wrangler secret put ADMIN_TOKEN` and `npx wrangler secret put MEMBER_TOKEN`, then run `npx wrangler deploy`. A Worker with a missing or short token does not start (EXP4008).

- **Memory is not shared** between a Worker's instances, and does not last: keep the users and the audit trail in D1 or KV before you rely on them.
- **`@expressots/micro/node`** (`serve()`, `rateLimit()`) does not run on Workers: import nothing from it in what `src/app.ts` loads.

## Documentation

The docs of ExpressoTS 5: https://doc.expresso-ts.com/docs/framework/overview

For coding agents, `AGENTS.md` has what every change needs. [`docs/agents.md`](docs/agents.md) has what only some need: uploads, cookies, CORS, rate limits, events, OpenAPI, the error codes and more.

## Generating code

The CLI writes code in the style of this project. It lists a route in its module; an `@onEvent` handler you list yourself:

```bash
expressots g s order-create post   # src/order/create/: controller, DTO; OrderModule, listed in createApp()
expressots g s order-list get      # added to the same OrderModule
expressots g usecase order-create  # a use case beside the controller, when a route does more than one thing
expressots g ev order-created       # src/events/order-created.event.ts
expressots g h order-created --event OrderCreated
# then add OrderCreatedHandler to a createModule([...])
```

The commands and path forms are v4's; see [Generate](https://doc.expresso-ts.com/docs/cli/generate#v5-preview-projects).
