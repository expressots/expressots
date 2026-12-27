# What only some changes need

`AGENTS.md` has the rules for every change. Everything here is from `@expressots/core` unless it says otherwise.

## Guards and authenticators

The account a client names must be the one signed in:

```ts
// src/auth/same-account.guard.ts
import type { Guard } from "@expressots/core";
import type { Account } from "./token.authenticator";

export const sameAccount: Guard<Account> = {
    name: "sameAccount",
    check: ({ request, principal }) =>
        principal?.details.name === request.headers.get("x-account"),
};

// on a route:
// @GET("/mine", { guards: [sameAccount] })
```

- `check` runs before the schemas. Only `true`, or a promise of it, lets the request through. Anything else is a 401 with `WWW-Authenticate` without a caller, a 403 with one; for another answer, throw an `AppError`. To `inject()`, write a `@provideSingleton()` class with `name` and `check`, and list the class in `guards`. Compare a secret in constant time.
- An authenticator (`src/auth/token.authenticator.ts`) says who is calling, a guard whether this request may go on. `authenticate` in `src/app.ts` takes a `@provideSingleton()` class whose `authenticate(request, env)` returns `{ details, roles }`; `undefined` is a 401.
- The application's guard is `guards: [requireAuth()]` in `src/app.ts`. `public: true` drops the application's guards, not the route's own. `requireRoles("admin")` is `Roles.require("admin")`, the name unchecked.

## Answers

- `status` holds for all but a `Response`; without it: 200, or 204 when nothing is returned. With `status: 204` (205, 304) a returned value is dropped. HTML takes a `Response`.
- `StatusCode` has HTTP's names: `Conflict`, `PayloadTooLarge` (413), `UnprocessableEntity` (422), `TooManyRequests`, ….

## Bodies

- `z.strictObject({ … })` refuses a field it does not list; `z.object({ … })` drops it.
- A body with at least one of its fields and no other: `z.strictObject({ … }).partial().refine((b) => Object.keys(b).length > 0, "Give a field")`.

## Uploads

`@POST("/avatar", { maxBodySize: 5 * 1024 * 1024 })`; a multipart field is a `File` in `body`, checked by `body: z.object({ avatar: z.file() })`. Without `maxBodySize` a body over 1 MiB is a 413.

## Cookies

- Set: `return Response.json(data, { headers: { "set-cookie": cookie("theme", "dark", { maxAge: 86400 }) } })`; `maxAge` is in seconds. Two: `headers: [["set-cookie", a], ["set-cookie", b]]`. Remove: `cookie("theme", "", { maxAge: 0 })`.
- They are not signed: for a session, send only a random id and keep the rest on the server.

## CORS and security headers

`createApp(..., { middleware: [cors({ origin: "https://app.example.com" }), secureHeaders()] })`, both from `@expressots/micro/middleware`. Not on a route: a preflight matches none. Options have the names of the `cors` package and helmet; `origin` is required, HSTS and CSP are off until given a value.

## Access log

`requestLog()` from `@expressots/micro/middleware`, first in `middleware` of `createApp()`. In production it, errors and the start are one line of JSON each; there is no logger to inject.

## Rate limit

On sign-in routes only: `@POST("/sign-in", { public: true, middleware: [rateLimit()] })`, from `@expressots/micro/node`: 100 requests a minute per client, then 429. Behind a proxy, `serve(app, { port, trustProxy: 1 })` (how many proxies), or all clients share one limit. `clientAddress(request)`, same import, is the caller's IP. `rateLimit()` needs the client's address: on Bun and Deno start with `serve()`, not an exported handler; on Workers use the platform's own limit.

## State, start and stop

- A controller is one frozen instance for all requests: a mutable array, object, `Map` or `Set` in a field stops the start (EXP1010). Use a local variable or a provider.
- Side effects (connecting to a database) go in a provider's `bootstrap()` (503 if it fails), not a constructor, and are undone in `shutdown()`: `serve()` runs it on SIGTERM and SIGINT, so write no signal handler. A `bootstrap()` that throws closes what it opened itself: its `shutdown()` does not run. A singleton that is injected only under a condition gets neither call unless a module lists it.
- Infrastructure lives in `src/providers/x.provider.ts`.

## Environment variables

- In a class: `private readonly env = inject(ENV)`. Booleans are `z.stringbool()`.
- A secret never gets a fallback value. `.env` holds the demo's two, `ADMIN_TOKEN` and `MEMBER_TOKEN`, random and at least 32 bytes each.
- They are read when `src/app.ts` is imported, before `createTestApp()`: change one for a test with `mockProviders` on `ENV`, not with the option `env`.

## Tests

- `createTestApp(app, { env, mockProviders: [{ provide, useValue }] })` sets variables and replaces providers.
- `execute()` returns `{ status, headers, body }`; `.set(name, value)` sends a header, `.auth(token)` a Bearer token.

## Events

A class, published with `inject(EventEmitter).emit(new Event(...))`; handled by a class marked `@onEvent(Event)` with `handle(event)`, listed in a module.

## Cloudflare Workers

`worker.ts` and `wrangler.toml` as in the template's [README](https://github.com/expressots/expressots/blob/main/templates/v5-preview/README.md#on-cloudflare-workers). What `src/app.ts` loads must not import `@expressots/micro/node` or a Node module.

## OpenAPI

`npx expressots openapi` writes `openapi.json` from the application; never edit it by hand. `--fail-on-drift openapi.json` checks it in CI.

## Type files

`node_modules/@expressots/core/lib/cjs/types/next/auth.d.ts` for guards and callers; beside it `records.d.ts` (a route's options) and `app.d.ts` (`createApp()`).

## Names

What you call is camelCase; types are PascalCase with no `I` prefix; HTTP methods are `@GET`, `@POST`, `@PUT`, `@PATCH`, `@DELETE`.

## Commands and generators

- `npm run dev` sets `NODE_ENV=development`: errors show details; unset is production. With Bun `bun run test`, not `bun test`.
- `npm run check` loads `src/app.ts` with `.env`, without starting it, and reports a wiring mistake with its EXP code and the `Fix:` to follow. `npm run inspect -- --json` prints `describe()`.
- `expressots g s <feature-name> <get|post|put|patch|delete>`: a route in `src/<feature>/<name>/` (controller, DTO), listed in the feature's module, the module in `createApp([...])`. For a route that does more than one thing, `expressots g usecase <feature-name>` adds a use case.
- `g c`, `g u`, `g d`, `g p`, `g e`, `g mo`, `g i`, `g ev`, `g h --event <Event>`, `g gu`: one file each. `g mi` and `g cfg` are refused.

## Error codes

| Code    | Meaning                                                                | Fix                                                                                         |
| ------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| EXP1001 | Nothing provides a dependency                                          | Mark the class `@provideSingleton()` (or `@provide()`), or list a token's value in a module |
| EXP1006 | A token provided twice                                                 | Keep one                                                                                    |
| EXP1007 | A guarded route, and no class in `authenticate`; a function is none    | `createApp(..., { authenticate: YourAuthenticator })`                                       |
| EXP1008 | An `@onEvent` handler made per request                                 | Remove `@provide()` from it                                                                 |
| EXP2005 | 401: no authenticated caller                                           | Send a valid Bearer token, or mark the route public                                         |
| EXP3003 | 400: a schema refused the request                                      | Read `errors[].in` and `errors[].field`; at most 100 are listed                             |
| EXP4001 | Another process has the port                                           | Stop it, or start on another port with `PORT=<n>`                                           |
| EXP4002 | A warning from `check`: a controller in no module, its routes give 404 | Add it to a `createModule([...])`, and that module to `createApp([...])`                    |
| EXP4006 | An option or value that cannot be used                                 | Follow its `Fix:`                                                                           |
| EXP4008 | An environment variable is missing or wrong                            | Set it in `.env` or the platform                                                            |
