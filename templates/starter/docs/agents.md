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

- `check` may return a promise. To `inject()`, write a `@provideSingleton()` class with `name` and `check`, and list the class in `guards`. Compare a secret in constant time.
- An authenticator (`src/auth/token.authenticator.ts`) says who is calling, a guard whether this request may go on. `authenticate` in `src/app.ts` takes a `@provideSingleton()` class whose `authenticate(request, env)` returns `{ details, roles }`; `undefined` is a 401.
- The application's guard is `guards: [requireAuth()]` in `src/app.ts`. `public: true` drops the application's guards, not the route's own. `requireRoles("admin")` is `Roles.require("admin")`, the name unchecked. For either of two: `guards: [anyGuards(requireRoles("a"), requireRoles("b"))]`. In a `const` of options with two guards, give each the account's type: `requireRoles<Account>("admin")`.

## Signing in

Google, GitHub or OpenID Connect: `npm install @expressots/auth@<version of core in package.json>`. `const auth = createAuth({ origin, secret, providers: [google({ clientId, clientSecret })] })`; add `auth.module` to `createApp([...])`, pass `authenticate: auth.authenticator`, and link to `/api/auth/google`. Register `<origin>/api/auth/google/callback` with the provider. Never write an OAuth flow by hand. Key accounts by `profile.id`, never by email. Without `onSignIn`, anyone with an account at the provider gets in.

## Answers

- `status` holds for all but a `Response`; without it: 200, or 204 when nothing is returned. With `status: 204` (205, 304) a returned value is dropped. HTML takes a `Response`.

## Bodies

- A body schema checks JSON, forms, multipart and text. A route that wants raw bytes has no body schema and reads `body`.
- JSON sent as `text/plain` is text: a 400, "expected object". Send `content-type: application/json`.
- `z.strictObject({ … })` refuses a field it does not list; `z.object({ … })` drops it.
- A body with at least one of its fields and no other: `z.strictObject({ … }).partial().refine((b) => Object.keys(b).length > 0, "Give a field")`.

## Uploads

`@POST("/avatar", { maxBodySize: 5 * 1024 * 1024 })`; a multipart field is a `File` in `body`, or a string if the caller sent text: `body: z.object({ avatar: z.file() })` refuses that. Without `maxBodySize` a body over 1 MiB is a 413. The file's `name` and `type` are the caller's words: choose the name you store it under yourself, and look at the bytes for what it is.

## Cookies

- Set: `return Response.json(data, { headers: { "set-cookie": cookie("theme", "dark", { maxAge: 86400 }) } })`; `maxAge` is in seconds. Two: `headers: [["set-cookie", a], ["set-cookie", b]]`. Remove: `cookie("theme", "", { maxAge: 0 })`.
- They are not signed: for a session, use `@expressots/auth`, or send only a random id and keep the rest on the server.

## Middleware

`(request, ctx, next)`, a `Middleware` of `@expressots/micro`, for every route in `createApp(..., { middleware })` or for one in its options: `const res = await next(); res.headers.set("x-a", "1"); return res;`. One that returns nothing lets the request go on: refuse with a guard. The handler gets `{ body }` and returns the value: there is no `req.body` or `res.json()`.

## CORS and security headers

`createApp(..., { middleware: [cors({ origin: "https://app.example.com" }), secureHeaders()] })`, both from `@expressots/micro/middleware`. Not on a route: a preflight matches none. Options have the names of the `cors` package and helmet; `origin` is required, HSTS and CSP are off until given a value.

## Access log

`requestLog()` from `@expressots/micro/middleware`, first in `middleware` of `createApp()`. In production it, errors and the start are one line of JSON each; there is no logger to inject.

## Rate limit

On sign-in routes only: `@POST("/sign-in", { public: true, middleware: [rateLimit()] })`, from `@expressots/micro/node`: 100 requests a minute per client, then 429. Behind a proxy, `serve(app, { port, trustProxy: 1 })` (how many proxies), or all clients share one limit. `clientAddress(request)`, same import, is the caller's IP. `rateLimit()` needs the client's address: on Bun and Deno start with `serve()`, not an exported handler; on Workers use the platform's own limit.

## Events

- `await emit(event)` waits for all handlers, lowest `priority` first: `@onEvent(Event, { priority: 1 })`, 0 without it. One that throws is logged, and the others run.
- `emit(event, { defer: true })` does not wait for a handler's timer or I/O; what a handler does before that still delays the answer.
- An `@onEvent` class in no module never runs.

## State, start and stop

- `inject()` works in class fields, not in a handler or in `new S()`.
- `{ provide: NAME, useFactory }` runs once per request. For one value per application add `scope: "application"`; without it, a singleton that injects it stops the start (EXP1003).
- A controller is one frozen instance for all requests: a mutable array, object, `Map` or `Set` in a field stops the start (EXP1010). Use a local variable or a provider.
- Side effects (connecting to a database) go in a provider's `bootstrap()`, not a constructor, and are undone in `shutdown()`: `serve()` runs it on SIGTERM and SIGINT, so write no signal handler. If a `bootstrap()` fails, `serve()` opens no port and rejects with EXP4003; only an exported handler answers 503. A `bootstrap()` that throws closes what it opened itself: its `shutdown()` does not run. A singleton that is injected only under a condition gets neither call unless a module lists it.
- A promise nobody awaits ends the Node process when it rejects.
- Infrastructure lives in `src/providers/x.provider.ts`.

## Environment variables

- The handler's `env` is what `serve(app, { env })` was given; prefer `defineEnv()`, as `src/env.ts` does.
- `.env` holds the demo's two, `ADMIN_TOKEN` and `MEMBER_TOKEN`, random, different and at least 32 bytes each. They are read when `src/app.ts` is imported, so the option `env` of `createTestApp()` comes too late for them.

## Tests

- `createTestApp(app, { env, mockProviders: [{ provide, useValue }] })` sets variables and replaces providers. It ignores a token the application does not use: check the name.
- `execute()` returns `{ status, headers, body }`. Without it nothing is sent, and `cleanup()` fails (EXP1015) only if the request has an expectation.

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
- `npm run check` loads `src/app.ts` with `.env`, without starting it, and reports a wiring mistake with its EXP code. It fails on a Node.js older than `engines` asks for, and when packages are not installed. It explains habits from NestJS, Express and v4. `npm run inspect -- --json` prints `describe()`.
- If a command prints `Fix:`, run that line first. `expressots prod` needs `expressots build` before it.
- `expressots g s <feature-name> <get|post|put|patch|delete>`: a route in `src/<feature>/<name>/` (controller, DTO), listed in the feature's module, the module in `createApp([...])`. An `@onEvent` handler (`g h`) you list yourself. For a route that does more than one thing, `expressots g usecase <feature-name>` adds a use case.
- `g c`, `g u`, `g d`, `g p`, `g e`, `g mo`, `g i`, `g ev`, `g h --event <Event>`, `g gu`: one file each. `g mi` and `g cfg` are refused.

## Error codes

<!-- prettier-ignore -->
| Code | Meaning | Fix |
| --- | --- | --- |
| EXP1001 | Nothing provides a dependency | Mark the class `@provideSingleton()`; list a token or an abstract class in a module |
| EXP1002 | From `check`: a constructor has parameters, and v5 passes none | Remove them, and write `inject()` in a field for each |
| EXP1003 | Something made once uses a class made per request | Mark that class `@provideSingleton()`; list a guard, a `useClass` or a `useFactory` with `scope: "application"` |
| EXP1004 | Providers need each other in a circle | Move what both need into a third |
| EXP1005 | `inject()` was called outside the application | Call it in a field or the constructor of a provider or controller |
| EXP1006 | A token provided twice | List it once |
| EXP1007 | A guarded route, and `authenticate` is missing or no class | `createApp(..., { authenticate: YourAuthenticator })` |
| EXP1008 | An `@onEvent` handler made per request | Mark its class `@provideSingleton()`, or list it with `scope: "application"` |
| EXP1009 | A route that an earlier one keeps from ever answering | List it before that one; if both are the same, delete one |
| EXP1010 | A controller's field can change, and all requests share it | Use a local variable, a provider or `Object.freeze()` |
| EXP1011 | `createAuth()` lacks a secret or has a setting it cannot use; at a sign-in, a 500: the session is over 4096 bytes | Set what the message names, from the environment; return less in `details`, such as only the user's id |
| EXP1012 | A v4 name, such as `bootstrap`, on v5's core | Write it in v5, or install `@expressots/compat` under core's name (with npm: `npm install @expressots/core@npm:@expressots/compat@5`) |
| EXP1015 | A test has expectations on a request it never sent | End the request with `.execute()` |
| EXP1016 | An entry of a module does nothing, such as a provider without `useClass`, `useValue` or `useFactory` | Follow its `Fix:` |
| EXP2002 | 500: an error nobody handled | Read it in the log; for a failure you expect, throw an `AppError` |
| EXP2003 | 404: no route has this method and path | Compare with `npx expressots inspect` |
| EXP2005 | 401: no authenticated caller | Send what `authenticate()` reads, such as a Bearer token. If only the application's guards refuse, the route can be `public: true` |
| EXP2006 | 403: a guard refused the caller | Call as someone the route's guards allow, or change the guards |
| EXP2007 | A sign-in expired, was cancelled or began in another browser (400), or was refused (403) | Sign in again at `origin`; a 403 is `onSignIn`'s refusal, or a logout from another site |
| EXP2008 | 502: the sign-in provider failed | Do what `detail` says: usually the client secret or the callback URL |
| EXP3003 | 400: a schema refused the request | Read `errors[].in` and `errors[].field`; at most 100 are listed. "expected object": send `content-type: application/json` |
| EXP4001 | Another process has the port | Stop it, or start on another port with `PORT=<n>` |
| EXP4002 | From `check`, a warning: a controller in no module gives 404 | Add it to a `createModule([...])`, and that module to `createApp([...])` |
| EXP4003 | A provider's `bootstrap()` failed: `serve()` rejects and opens no port, an exported handler answers 503 | Correct what the log names, and start again |
| EXP4006 | An option or value that cannot be used | Follow its `Fix:` |
| EXP4007 | `createTestApp()` cannot use what it got, or is closed already | Follow its `Fix:` |
| EXP4008 | An environment variable is missing or wrong | Set it in `.env` or the platform |
| EXP4016 | 500: `authenticate()` gave an error, or no `details` | Return `{ details, roles }` or `undefined`; await `details`, throw errors |
| EXP4022 | From `check`: `@expressots/compat` is installed as core or micro | `npm install "@expressots/core@^5.0.0"`, or `"@expressots/micro@^5.0.0"` |
