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
- The application's guard is `guards: [requireAuth()]` in `src/app.ts`. `public: true` drops the application's guards, not the route's own. `requireRoles("admin")` is `Roles.require("admin")`, the name unchecked. In a `const` of options with two guards, give each the account's type: `requireRoles<Account>("admin")`.

## Answers

- `status` holds for all but a `Response`; without it: 200, or 204 when nothing is returned. With `status: 204` (205, 304) a returned value is dropped. HTML takes a `Response`.

## Bodies

- `z.strictObject({ … })` refuses a field it does not list; `z.object({ … })` drops it.
- A body with at least one of its fields and no other: `z.strictObject({ … }).partial().refine((b) => Object.keys(b).length > 0, "Give a field")`.

## Uploads

`@POST("/avatar", { maxBodySize: 5 * 1024 * 1024 })`; a multipart field is a `File` in `body`, checked by `body: z.object({ avatar: z.file() })`. A body schema checks JSON, forms, multipart and text. A route that wants raw bytes has no body schema and reads `body`. Without `maxBodySize` a body over 1 MiB is a 413. The file's `name` and `type` are the caller's words: choose the name you store it under yourself, and look at the bytes for what it is.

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

- In a class: `private readonly env = inject(ENV)`.
- A secret never gets a fallback value. `.env` holds the demo's two, `ADMIN_TOKEN` and `MEMBER_TOKEN`, random, different and at least 32 bytes each. They are read when `src/app.ts` is imported, so the option `env` of `createTestApp()` comes too late for them.

## Tests

- `createTestApp(app, { env, mockProviders: [{ provide, useValue }] })` sets variables and replaces providers.
- `execute()` returns `{ status, headers, body }`; `.set(name, value)` sends a header, `.auth(token)` a Bearer token.

## Cloudflare Workers

`worker.ts` and `wrangler.toml` as in the template's [README](https://github.com/expressots/expressots/blob/main/templates/starter/README.md#on-cloudflare-workers). What `src/app.ts` loads must not import `@expressots/micro/node` or a Node module.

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

| Code    | Meaning                                                            | Fix                                                                       |
| ------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| EXP1001 | Nothing provides a dependency                                      | Mark the class `@provideSingleton()`, or list a token's value in a module |
| EXP1002 | From `check`: a constructor has parameters, and v5 passes none     | Remove them, and write `inject()` in a field for each                     |
| EXP1003 | Something made once uses a class made per request                  | Mark that class `@provideSingleton()`                                     |
| EXP1004 | Providers need each other in a circle                              | Move what both need into a third                                          |
| EXP1005 | `inject()` was called outside the application                      | Call it in a field or the constructor of a provider or controller         |
| EXP1006 | A token provided twice                                             | List it once                                                              |
| EXP1007 | A guarded route, and `authenticate` is missing or no class         | `createApp(..., { authenticate: YourAuthenticator })`                     |
| EXP1008 | An `@onEvent` handler made per request                             | Mark its class `@provideSingleton()`, or remove `@provide()`              |
| EXP1009 | A route that an earlier one keeps from ever answering              | List it before that one; if both are the same, delete one                 |
| EXP1010 | A controller's field can change, and all requests share it         | Use a local variable, a provider or `Object.freeze()`                     |
| EXP1011 | `createAuth()` lacks a setting or cannot use one                   | Follow its `Fix:`                                                         |
| EXP1012 | A v4 name, such as `bootstrap`, on v5's core                       | Write it in v5, or install `@expressots/compat` under core's name         |
| EXP1015 | A test has expectations on a request it never sent                 | End the request with `.execute()`                                         |
| EXP1016 | From `check`: an entry of a module does nothing                    | Follow its `Fix:`                                                         |
| EXP2002 | 500: an error nobody handled                                       | Read it in the log; for a failure you expect, throw an `AppError`         |
| EXP2003 | 404: no route has this method and path                             | Compare with `npx expressots inspect`                                     |
| EXP2005 | 401: no authenticated caller                                       | Send a valid Bearer token, or mark the route public                       |
| EXP2006 | 403: a guard refused the caller                                    | Call as someone the route's guards allow, or change the guards            |
| EXP2007 | `createAuth()`: a sign-in expired, was cancelled or is not allowed | Sign in again; who may is up to `onSignIn`                                |
| EXP2008 | 502: the sign-in provider failed                                   | Read `detail`; the log has the same line                                  |
| EXP3003 | 400: a schema refused the request                                  | Read `errors[].in` and `errors[].field`; at most 100 are listed           |
| EXP4001 | Another process has the port                                       | Stop it, or start on another port with `PORT=<n>`                         |
| EXP4002 | From `check`, a warning: a controller in no module gives 404       | Add it to a `createModule([...])`, and that module to `createApp([...])`  |
| EXP4003 | 503: a provider's `bootstrap()` failed                             | Correct what the log names, and start again                               |
| EXP4006 | An option or value that cannot be used                             | Follow its `Fix:`                                                         |
| EXP4007 | `createTestApp()` cannot use what it got, or is closed already     | Follow its `Fix:`                                                         |
| EXP4008 | An environment variable is missing or wrong                        | Set it in `.env` or the platform                                          |
| EXP4016 | 500: `authenticate()` gave an error, or no `details`               | Return `{ details, roles }` or `undefined`; await `details`, throw errors |
| EXP4022 | From `check`: `@expressots/compat` is installed as core            | `npm install "@expressots/core@^5.0.0"`                                   |
