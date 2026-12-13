# @expressots/micro

## 4.5.2

### Patch Changes

- ExpressoTS 4.5.2 fixes two things: console.error(err) in an application class prints the error and its stack again instead of {} (most visible in production with Express 5.3.0), and a validation error now names a key the schema doesn't allow in its field.

## 4.5.1

### Patch Changes

- 2085a99: An application on AWS Lambda with no `NODE_ENV` answers errors as production: no unexpected error's message, and no close routes in a 404. Lambda does not set `NODE_ENV`, and `@expressots/micro` treated an unset one as development there, where `isProductionEnvironment()` in core already treats it as production since 4.5.0. The two now follow the same rule. `NODE_ENV=development` keeps the details in a local run.
- `@expressots/micro` on AWS Lambda without `NODE_ENV` now answers errors as production, with no error messages or nearby routes leaked, matching core; and `cloudflareBindings<Env>()` in adapter-express accepts optional bindings under `strictNullChecks`.

## 4.5.0

### Minor Changes

- 495de6e: A new package, `@expressots/micro`: the fetch-native runtime of RFC #947. A handler takes a Fetch `Request` and returns a `Response` or a value, so one application runs on Node, Cloudflare Workers, Vercel Edge, Deno and Bun. It imports nothing from Node outside `@expressots/micro/node`, and a Worker built with it needs no `nodejs_compat` flag: 5.75 KiB gzip, where `micro()` on Express is 202 KiB.

  - Routes match as Express matches them, `:name` and `*name` included, and `app.routes()` lists them.
  - Middleware runs in the order it was added among the routes, and answers by returning a value or lets the request go on with `next()`.
  - Errors are problem documents with the framework's codes: `EXP2003` with the closest routes for a path that matches none, `EXP2002` for an unexpected error, whose message is sent outside production only.
  - Request and response bodies stream, every `Set-Cookie` header is kept, a binary body arrives byte for byte, and a repeated query key keeps all its values.
  - `serve(app)` and `toNodeHandler(app)` from `@expressots/micro/node` run an application on Node.

  Nothing changes for `micro()` in `@expressots/adapter-express`; moving it onto this runtime is a later step of the RFC.

- 9a79c9f: Cloudflare Workers on the fetch-native runtime, step 2 of RFC #947.

  - `@expressots/micro/cloudflare`: typed tokens for KV, D1, R2 and Queue bindings, `cloudflareBindings<Env>()`, resolved per request with `servicesOf(ctx.env)`. The same tokens as `cloudflareBindings()` in `@expressots/adapter-express`, and an optional binding (`CACHE?: KVNamespace`) is accepted under `strictNullChecks`.
  - `ctx.body()` reads at most 1 MiB, as the Cloudflare adapter does, and answers a larger body with 413: from its declared length before a byte is read, and as it streams when it declares none. `micro({ maxBodySize })` changes the limit.

  The adapter's bindings acceptance suite, unchanged, passes inside workerd against a Worker built this way, with no `nodejs_compat` flag. `cloudflareAdapter` and the Cloudflare scaffold are unchanged.

- 4.5.0: a new fetch-native runtime, `@expressots/micro`, with typed Cloudflare bindings and a Node adapter. New Cloudflare Workers are built on it at 6 KiB, against about 202 KiB, with no `nodejs_compat`. Workers and Lambda with no `NODE_ENV` no longer send error details to clients. Existing applications are otherwise unchanged.
