# Agent instructions

ExpressoTS **v5 preview** (4.6): the v5 API from `@expressots/core/next`, with v4's names. Do not use v4's `AppExpress`, `CreateModule` from `@expressots/core`, parameter decorators (`@body()`, `@param()`), or NestJS's names (`@Injectable`, `@Module`, `@UseGuards`, `canActivate`, `ExecutionContext`).

## Writing code

A whole route, its module and its place in the application:

```ts
// src/notices/notice.controller.ts
import {
    AppError,
    POST,
    StatusCode,
    controller,
    inject,
    type Principal,
} from "@expressots/core/next";
import { z } from "zod";
import { Roles } from "../auth/roles";
import type { Account } from "../auth/token.authenticator";
import { UserRepository } from "../users/user.repository";

const Params = z.object({ userId: z.coerce.number().int() });
const Body = z.strictObject({ text: z.string().min(1) });

@controller("/notices")
export class NoticeController {
    private readonly users = inject(UserRepository);

    @POST("/:userId", {
        params: Params,
        body: Body,
        guards: [Roles.require<Account>("admin")],
    })
    send({
        params,
        body,
        principal,
    }: {
        params: z.infer<typeof Params>;
        body: z.infer<typeof Body>;
        principal: Principal<Account>;
    }) {
        const user = this.users.find(params.userId);
        if (!user) throw new AppError("No such user", StatusCode.NotFound);
        return { to: user.name, from: principal.details.name, text: body.text };
    }
}

// src/notices/notice.module.ts
import { createModule } from "@expressots/core/next";
import { NoticeController } from "./notice.controller";

export const NoticeModule = createModule([NoticeController]);

// src/app.ts: one import, one more module; keep the options
// import { NoticeModule } from "./notices/notice.module";
// export const app = createApp([AppModule, UserModule, AuditModule, NoticeModule], {
```

A guard of your own: the account a client names must be the one signed in:

```ts
// src/auth/same-account.guard.ts
import type { Guard } from "@expressots/core/next";
import type { Account } from "./token.authenticator";

export const sameAccount: Guard<Account> = {
    name: "sameAccount",
    check: ({ request, principal }) =>
        principal?.details.name === request.headers.get("x-account"),
};

// on a route:
// @GET("/mine", { guards: [sameAccount] })
```

- `check` gets `{ request, params, query, env, principal }`, before the schemas. Only `true`, or a promise of it, lets the request through. Anything else is a 401 with `WWW-Authenticate` without a caller, a 403 with one; for another answer, throw an `AppError`. To `inject()`, write a `@provideSingleton()` class with `name` and `check`, and list the class. Compare a secret in constant time.
- An `Authenticator` says who is calling (`src/auth/token.authenticator.ts`), a guard whether this request may go on. `public: true` drops the application's guards, not the route's own. `requireRoles("admin")` is `Roles.require("admin")`, the name unchecked.
- `StatusCode` has HTTP's names: `Conflict`, `PayloadTooLarge` (413), `UnprocessableEntity` (422), `TooManyRequests`, ….
- Types: `node_modules/@expressots/core/lib/cjs/types/next/auth.d.ts` for guards and callers; beside it `records.d.ts` (a route's options) and `app.d.ts` (`createApp()`).
- Case: what you call is camelCase; types are PascalCase with no `I` prefix; HTTP methods are `@GET`, `@POST`, `@PUT`, `@PATCH`, `@DELETE`.
- Layout: a feature folder with `x.controller.ts`, `verb-x.usecase.ts`, `x.dto.ts`, `x.entity.ts`, `x.repository.ts`, `x.module.ts`; infrastructure in `src/providers/x.provider.ts`.
- A use case, repository or provider is `@provideSingleton()` (one per application) unless it keeps per-request state (`@provide()`). No module lists it. Values use a typed token, `token<string>("NAME")`, listed in a module: `{ provide: NAME, useValue }`.
- A controller alone needs no module: list it in `createApp([UserModule, HealthController])`.
- A route's options: `{ params, query, body, headers, status, guards, interceptors, public }`. The handler takes one object, `{ body, params, query, headers, cookies, principal, request, env }`, and returns the response: a value as JSON, a string as plain text (HTML takes a `Response`), or a `Response`. `status` holds for all but a `Response`; without it: 200, or 204 when nothing is returned. With `status: 204` (205, 304) a returned value is dropped.
- Upload: `@POST("/avatar", { maxBodySize: 5 * 1024 * 1024 })`; a multipart field is a `File` in `body`, checked by `body: z.object({ avatar: z.file() })`. Without it a body over 1 MiB is a 413.
- Set a cookie: `return Response.json(data, { headers: { "set-cookie": cookie("theme", "dark", { maxAge: 86400 }) } })`, `cookie` from `@expressots/core/next`, seconds; two: `headers: [["set-cookie", a], ["set-cookie", b]]`; remove: `cookie("theme", "", { maxAge: 0 })`. Not signed: for a session, send only a random id and keep the rest on the server.
- **Every route needs a caller** (`guards: [requireAuth()]` in `src/app.ts`). Mark a route `{ public: true }` to open it.
- Who is calling: `authenticate` in `src/app.ts` takes a class, or an arrow function `(request, env) => ({ details, roles })` when it needs no `inject()`; `undefined` is a 401.
- To read `principal`, the route names a guard, as above; for any caller, `requireAuth<Account>()`. Without one it does not compile.
- CORS and security headers: `createApp(..., { middleware: [cors({ origin: "https://app.example.com" }), secureHeaders()] })`, both from `@expressots/micro/middleware`. Not on a route: a preflight matches none. Options have the names of the `cors` package and helmet; `origin` is required, HSTS and CSP are off until given a value.
- Access log: `requestLog()`, same import, first in `middleware`. In production it, errors and the start are one line of JSON each; there is no logger to inject.
- Rate limit: on sign-in routes only, `@POST("/sign-in", { public: true, middleware: [rateLimit()] })`, from `@expressots/micro/node`: 100 requests a minute per client, then 429. Behind a proxy, `serve(app, { port, trustProxy: 1 })` (how many proxies), or all clients share one limit. `clientAddress(request)`, same import, is the caller's IP.
- Do not keep state in a controller's fields: it is one frozen instance for all requests, and a mutable array, object, `Map` or `Set` in a field stops the start (EXP1010). Use a local variable or a provider.
- Side effects (connecting to a database) go in `bootstrap()` (503 if it fails), not a constructor, and are undone in `shutdown()`: `serve()` runs it on SIGTERM and SIGINT, so write no signal handler. A `bootstrap()` that throws closes what it opened itself: its `shutdown()` does not run. A singleton that is injected only under a condition gets neither call unless a module lists it. A secret never gets a fallback value. `.env` holds the demo's two, `ADMIN_TOKEN` and `MEMBER_TOKEN`, random and at least 32 bytes each.
- Environment variables: add each to the schema in `src/env.ts`, to `.env` and to `.env.example`, never `process.env.X` elsewhere. In a class: `private readonly env = inject(ENV)`. Booleans are `z.stringbool()`. They are read when `src/app.ts` is imported, before `createTestApp()`: give a variable with no default a test value at the top of `jest.config.ts` (`process.env.X ??= "test-value"`), and change one for a test with `mockProviders` on `ENV`, not `env`.
- Cloudflare Workers: `worker.ts` and `wrangler.toml` as in README.md. What `src/app.ts` loads must not import `@expressots/micro/node` or a Node module.
- Events: a class, published with `inject(EventEmitter).emit(new Event(...))`; handled by a class marked `@onEvent(Event)` with `handle(event)`, listed in a module.
- Tests: in `beforeAll`, `test = await createTestApp(app)` from `@expressots/core/testing`; in `afterAll`, `test.cleanup()`. Then `await test.request.post("/api/users").auth(env.MEMBER_TOKEN).send({ name, email }).expectStatus(201).execute()`, which returns `{ status, headers, body }`; `env` from `../src/env`, a header with `.set(name, value)`. The options `env` and `mockProviders: [{ provide, useValue }]` set variables and replace providers.

## Commands

- `npm run dev`, `npm run build`, `npm test` (the check, then the tests; with Bun `bun run test`, not `bun test`).
- `npm run check`: loads `src/app.ts` with `.env`, without starting it, and reports a wiring mistake with its EXP code and the `Fix:` to follow. `npm run inspect` lists routes, guards, public routes and providers (`-- --json` for `describe()`).
- `npx expressots openapi` writes `openapi.json` from the application; never edit it by hand. `--fail-on-drift openapi.json` checks it in CI.
- `TS1241` on a route decorator means the handler's type does not fit the route's options. Read the two types after it.

## Generating code

`expressots.config.ts` has `preview: "v5"`, so `expressots g` writes v5 code.

- `expressots g s <feature-name> <get|post|put|patch|delete>`: a route in `src/<feature>/<name>/` (controller, use case, DTO), listed in the feature's module, the module in `createApp([...])`.
- `g c`, `g u`, `g d`, `g p`, `g e`, `g mo`, `g i`, `g ev`, `g h --event <Event>`, `g gu`: one file each. `g mi` and `g cfg` are refused.

## Error codes

| Code    | Meaning                                                                | Fix                                                                                         |
| ------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| EXP1001 | Nothing provides a dependency                                          | Mark the class `@provideSingleton()` (or `@provide()`), or list a token's value in a module |
| EXP1006 | A token provided twice                                                 | Keep one                                                                                    |
| EXP1007 | A guarded route, and no `authenticate` that `createApp()` can use      | `createApp(..., { authenticate })`                                                          |
| EXP1008 | An `@onEvent` handler made per request                                 | Remove `@provide()` from it                                                                 |
| EXP2005 | 401: no authenticated caller                                           | Send a valid Bearer token, or mark the route public                                         |
| EXP3003 | 400: a schema refused the request                                      | Read `errors[].in` and `errors[].field`; at most 100 are listed                             |
| EXP4001 | Another process has the port                                           | Stop it, or start on another port with `PORT=<n>`                                           |
| EXP4002 | A warning from `check`: a controller in no module, its routes give 404 | Add it to a `createModule([...])`, and that module to `createApp([...])`                    |
| EXP4006 | An option or value that cannot be used                                 | Follow its `Fix:`                                                                           |
| EXP4008 | An environment variable is missing or wrong                            | Set it in `.env` or the platform                                                            |
