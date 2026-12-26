# Design sketch: ExpressoTS 5.0.0

- **Status:** for the maintainer's approval. Nothing here is built.
- **Date:** 2026-12-22, against `2912311d`. Builds on the [v5 RFC](../rfcs/2026-12-05-v5-decorator-first-api.md); where this sketch departs from it, it says so.
- **Marks:** **[ran]** I ran it for this sketch ([how](#appendix-what-was-run)). **[bench]** is from expressots/benchmark, 22 December. **[read]** is from the code. Anything else is a proposal.

## In short

1. `@expressots/core` becomes v5. v4's core moves to `@expressots/compat`; `adapter-express` keeps its name. A v4 project keeps building with **one changed line in `package.json`**, and can use v5 beside it. **[ran]**
2. v5 is not ready to be the default. Four gaps block it: errors that skip middleware, no shutdown on SIGTERM, no CORS / headers / rate limit, no env validation. (`serve(app, { fallback })`, also listed when this was written, was merged in #1066.)
3. The token gap to Express is mostly **turns** (+55%), not guidance length. Record tool calls before changing anything.
4. Ship 4.6.0 first. It is not released (npm `latest` is 4.5.2), so nobody outside has used the API that would become the default.

### The main choices against the five tests

| Choice                                                      | Speed, competitors                                                             | Tokens, AI awareness                                                              | Security                                                                                                                                |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| v5 at the root, v4 behind an alias                          | A v5 app installs 2 packages, not 4                                            | One import path to teach. A v4 import fails to compile and names its fix          | reflect-metadata leaves the default install                                                                                             |
| Middleware functions, not new `createApp()` options         | Written to the light response: 3 µs, not 25. Unused ones cost a Worker nothing | One concept that already exists                                                   | CORS and headers also reach 404s, refusals and errors, once D1 is fixed                                                                 |
| Headers in the template, not in the core                    | Keeps the 17 KiB gate                                                          | One visible line                                                                  | **Conflict:** security alone would make them a default. Bundle size wins here because the template covers new apps ([Q4](#7-decisions)) |
| Status 200 for every method                                 | None                                                                           | One rule. v4's 204 on PATCH dropped the body, which the benchmark lists as a trap | None. **Conflict** with migration: it is silent, so Upgrade must write the status                                                       |
| `defineEnv()`, `cookie()`, `rateLimit()` as plain functions | Run at start, or only where used                                               | One function each, no decorator, no module                                        | Safe by default; errors never show a value                                                                                              |

## Corrections to the roadmap

| Roadmap says                                                            | The code says                                                                                                                                                                                |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The inversify container leaves core's dependencies                      | Core has no `inversify` dependency: `src/di` is a fork inside core. `express` is an optional peer. What leaves is `reflect-metadata`, `@expressots/shared` and the optional peers **[read]** |
| One compat package holds the decorators, the container and `AppExpress` | `AppExpress` and the Express parameter decorators already live in `adapter-express`. Only core's half has to move ([section 1](#1-package-layout))                                           |
| "Finish" `expressots upgrade`                                           | The CLI has no `upgrade` command yet **[read]**                                                                                                                                              |
| Production problem documents and the JSON banner flip in 5.0.0          | Only v4 code has these defaults. v5 always answers problem documents and has no banner, so the flips belong to compat and `adapter-express`                                                  |
| 14 of 15 examples use the "api" preset (helmet, CORS, rate limit)       | They call it, but none installs `helmet`, `cors`, `express-rate-limit` or `compression`. The preset warns and applies none of them **[ran]**                                                 |

### Defects found on the way

| #   | Defect                                                                                                                                                                                                                                                                             | Consequence                                                                                                  |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| D1  | In micro, a thrown error rejects `next()`, so middleware after `await next()` never runs **[ran]**                                                                                                                                                                                 | CORS and security headers are missing on every `AppError` and 500. A browser reports a 404 as a CORS failure |
| D2  | `environmentOf` in `core/next` lacks micro's Lambda and Workers rules. With `NODE_ENV` unset on Lambda, a failed `bootstrap()` answers 503 with the raw error, in my test a database URL with its password **[ran]**. A Worker with `nodejs_compat` takes the same path **[read]** | Secret leak                                                                                                  |
| D3  | A returned string is sent as `text/html`. `"hi " + query.q` reflects a script tag **[ran]**. The RFC decided "sent as text"                                                                                                                                                        | XSS by default                                                                                               |
| D4  | `serve()` has no SIGTERM / SIGINT handler **[ran]**. v4's `bootstrap()` has                                                                                                                                                                                                        | `shutdown()` never runs in a container                                                                       |

## 1. Package layout

| Package                                   | 5.0.0                                                                                                             | Runtime dependencies                                                      |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `@expressots/core`                        | `.` is today's `/next`. `./next` is the same module                                                               | `@expressots/micro`                                                       |
| `@expressots/micro`                       | As today, plus `./middleware` ([section 2](#2-what-v5-lacks))                                                     | none                                                                      |
| `@expressots/compat` (new)                | v4's core, unchanged: `.`, `/testing`, `/di`, `/render`, `/path-resolver`. Its `/next` re-exports the real core 5 | `shared`, `reflect-metadata`, core 5 under the name `@expressots/core-v5` |
| `@expressots/adapter-express`             | As 4.6. `@expressots/core` becomes a **peer** instead of a dependency                                             | `express`, `qs`, `shared`, `reflect-metadata`                             |
| `shared`, `cli`, `studio`, `studio-agent` | Same names                                                                                                        | as today                                                                  |

**The one line.** Imports, `tsconfig` and code stay as they are:

```diff
-  "@expressots/core": "4.6.0",
+  "@expressots/core": "npm:@expressots/compat@5.0.0",
```

`adapter-express` and `shared` move to 5.0.0 like any version bump, and every text that shows the line says so. Tested with trial packages on `examples/01-starter-api`, npm and pnpm: it type-checks and starts, there is one copy of v4's core, and one file imports v4 and `@expressots/core/next` together **[ran]**. Since PR 18 `pnpm test:one-line` proves it from a local registry with npm, pnpm, Yarn 4 and Bun, with a real alias.

**Only the line, and the adapter stays at 4.6.2.** That adapter depends on core 4.6.2 exactly, so npm, pnpm, Yarn 4 and Bun each install two copies of v4's core, exit with 0 and warn of nothing **[ran]**. An `@OnEvent` handler is then lost without a word: the request answers 201, and `setupEventSystemForExpress()` finds 0 handlers instead of 2 **[ran]**. So compat refuses to put its controllers into the container of a core 4, once at the start, and `check` compares the installed versions before it starts anything: both say `EXP4018`. `micro()` of an old adapter has no container module, so there only `check` says it.

**A forgotten alias at run time.** Adapter 5 stopped on the first name core 5 lacks: a `TypeError` in CommonJS, a `SyntaxError` in ES modules. Its first import now asks core for `EXP1012_core_is_not_v4`, which only compat exports. CommonJS throws `EXP1012`; as an ES module no code runs, and Node prints that name with the import line, whose comment holds the fix **[ran]**.

**What the peer costs.** Tried apart from the one line, with a trial 4.6 adapter that has `@expressots/core` as a peer: an application that lists only the adapter does not start with Yarn 1 or Yarn 4 ("Cannot find module '@expressots/core'"), and with npm an update of the adapter alone stops (`ERESOLVE`) or, as `npm update`, changes nothing without a word **[ran]**. So the guide has to say: list `@expressots/core`, and update both together.

| Choice                              | Recommendation                                        | Why                                                                                                |
| ----------------------------------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `/next`                             | Keep it through 5.x, teach only the root, remove in 6 | It is how v5 is imported in an aliased project. The preview's code keeps compiling. Costs no bytes |
| `adapter-express` as a peer         | Yes                                                   | As a dependency, an aliased project gets two cores, and v4's registries are per copy               |
| Merge `adapter-express` into compat | No (departs from the RFC)                             | It would change every adapter import to save one package                                           |
| No change at all                    | Also supported: stay on 4.x ([Q2](#7-decisions))      |                                                                                                    |
| ESM only                            | Not in 5.0                                            | Halves the install, but the Jest setup in the templates is CommonJS                                |

**Forgotten alias.** Core 5 exports compile-time tombstones, as `AppFactory` is today, for the names every v4 app imports: `bootstrap`, `AppContainer`, `CreateModule`, `loadEnvSync`. The compiler then prints the alias line and `expressots upgrade`; a call throws the same text with a new code, EXP1012. They are pure, so an unused one should cost a Worker nothing; the gate checks it.

| Install, production only **[ran]** | Today                                 | 5.0.0                                                        |
| ---------------------------------- | ------------------------------------- | ------------------------------------------------------------ |
| v5 app                             | 4 packages, 10 MB (core alone 9.1 MB) | 2 packages, about 1.3 MB                                     |
| v4 app, no preset packages         | 73 packages                           | 74 expected, not installed: compat brings core 5, about 1 MB |

### 1.1 The step before 5.0 (PRs 17 and 18)

PR 17 moves v4's core to `packages/compat` while `@expressots/core` still has v4's names at its root. In 5.0 compat depends on core. Until PR 18, **core depends on compat**, never both.

| Where                                           | What is there after PR 17                                                                                                                                      |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/compat/src`                           | All of v4's core with its tests, and the three files v5 shares: `framework-error`, `error-codes`, `error-type`                                                 |
| `@expressots/compat/v5-shared`                  | An internal entry with only those three files. It reaches nothing else of v4, so the v5 Worker still runs without `nodejs_compat`                              |
| `packages/core/src/next`                        | v5, unchanged. It imports the same three paths, which now re-export `v5-shared`                                                                                |
| `packages/core/src/{index,testing,di,render,…}` | One line each: `export * from "@expressots/compat/…"`. `application/check-run` stays as a file because CLIs up to 4.6 look for it to tell which core they have |
| `packages/compat/src/testing/v5-application.ts` | The shape of a v5 application, which `createTestApp()` takes. An import of core's types, even of types alone, would close the cycle                            |

Every name core exports is the same object as compat's, so there is one container, one set of registries and one `FrameworkError`, whichever name a file imports.

**Why moves alone are not enough.** Core's root must still offer v4's names, so it needs the re-exports and the dependency. `src/next` must find its three files, so they need a re-export at the old paths. v4's `testing` took its types from `src/next`, so it needs a file that describes them.

**Rejected:**

| Layout                                                       | Why not                                                                                                                                                 |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The three files in both packages                             | Two `FrameworkError` classes: `instanceof` fails when v4 catches an error of v5                                                                         |
| A third package for them                                     | One more package to publish and explain for good, for three files that PR 18 brings back to core                                                        |
| The three files in `micro` or `shared`                       | They would become part of micro's surface, or `shared` a dependency of v5                                                                               |
| Core compiles compat's source into its own `lib`             | An aliased project gets compat, and with pnpm also core through the adapter: two containers, two sets of registries                                     |
| A package `@expressots/core-v5` in the workspace for a while | Its direction is already 5.0's, but v5 would move out of `packages/core` now and back in PR 18, and a name would be published that 5.0 uses as an alias |

**What PR 18 did with it.** The three files are back in core, the dependency is turned round, and `v5-shared` and core's re-exports are gone. It decided:

| Point                                    | Decision                                                                                                                                                                    |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Where compat takes `FrameworkError` from | `@expressots/core-v5/diagnostics`, an internal entry with the three files. From core's root, every v4 application would load all of v5 at its start, about 22 ms            |
| `testing`                                | v5's is in core and has nothing of v4. compat's wraps it, so that `createTestApp()` still takes an application of either kind and both use one table of in-process handlers |
| Optional packages (`node-require.ts`)    | Found from the application's `@expressots/core/di`, or `@expressots/compat/di`: an entry only v4's API has                                                                  |
| Tombstones                               | `bootstrap`, `AppContainer`, `CreateModule`, `loadEnvSync`, and `setupExpressoTSMatchers` in `/testing`. Names v5 also has: below                                           |
| `adapter-express` in the workspace       | Core is a peer and, for its own build and tests, a development dependency under the alias                                                                                   |

**A forgotten alias with a name both versions have [ran].** Such a name cannot be a tombstone:

| v4 code                                                                           | What core 5 shows                                                                                            |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `@provide(X)`, `@provideSingleton(X)`                                             | **Nothing.** v5's decorator takes options in that place and ignores a class. The class is provided as itself |
| `@inject(TOKEN)` on a property                                                    | TS2345: not assignable to `Token`                                                                            |
| `new AppError(message, status, "service")`                                        | TS2559 at the third argument. With two arguments it is right in both                                         |
| `implements Guard`, `combineGuards("AND", …)`                                     | TS2420, TS2345: v5's guard is `{ name, check }`                                                              |
| `implements Principal`                                                            | TS2416: `isInRole()` answers `boolean`, not a promise                                                        |
| `OnEventOptions` with `async`                                                     | TS2353                                                                                                       |
| `createTestApp(App)`                                                              | TS2345, and EXP1012 at run time                                                                              |
| `StatusCode`, `EventEmitter`, `createModule()`, `combineModules()`, `Interceptor` | Nothing in the uses tried                                                                                    |
| `FrameworkError`, `errorTypeUriForStatus`, `EventClass`, `GuardContext`, `Scope`  | Not tried                                                                                                    |

None of these names the alias line, but an application cannot start without `bootstrap`, whose tombstone does. A library of v4 providers alone, such as `templates/provider`, has none of the four names: the upgrade guide has to tell its author.

## 2. What v5 lacks

Rule used: 5.0.0 needs what v4's templates and examples rely on, or what an app cannot safely run without. The rest waits, because `serve(app, { fallback })` can carry any Express middleware meanwhile.

| Feature                                                   | v5 today                                                                                 | 5.0.0?                                                    | Smallest design                                                                                                                                                                                         | Others                                        |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| **Errors inside middleware** (D1)                         | Broken                                                                                   | **Yes, first**                                            | `next()` resolves with the problem document instead of rejecting                                                                                                                                        | Hono does this                                |
| **Security headers**                                      | None                                                                                     | **Yes**                                                   | `secureHeaders()` in `micro/middleware`: a fixed object, listed in the template's `createApp()`                                                                                                         | Hono: built in, opt-in. Fastify, Nest: helmet |
| **CORS**                                                  | None                                                                                     | **Yes**                                                   | `cors({ origin: [...] })`, the RFC's shape. `origin` is required. `"*"` with credentials stops the start                                                                                                | Hono built in; Fastify plugin; Nest option    |
| **Rate limit**                                            | None, and the handler cannot see the client's address                                    | **Yes, Node**                                             | `rateLimit({ windowMs, max })` in `micro/node`, in memory, answering 429 with `Retry-After`. Needs `ctx.clientAddress` and `serve(app, { trustProxy })`, off by default. On Workers, use the platform's | Fastify, Nest: a package. Hono: third party   |
| **Shutdown** (D4)                                         | `stop()` exists, nothing calls it on a signal                                            | **Yes**                                                   | `serve()` handles SIGTERM and SIGINT: stop accepting, wait up to 10 s, `app.stop()`                                                                                                                     | Nest opt-in; v4 does it                       |
| **Express fallback**                                      | Not built                                                                                | **Yes** (4.6.0 item 3)                                    | As in the RFC. Document that `createApp()`'s guards do **not** cover fallback routes                                                                                                                    |                                               |
| **Env validation**                                        | `env` in the handler is `undefined` on Node unless passed to `serve()`                   | **Yes**: all 16 v4 entry files checked call `loadEnvSync` | `defineEnv(schema)` returns a typed object, or throws a new EXP code naming each variable and never its value. Files are read by Node's `--env-file-if-exists`                                          | Nest: a package. Hono: none                   |
| **Logging**                                               | Multi-line `console.error` on a 500 only                                                 | **Yes, small**                                            | In production, one JSON line per unexpected error and one at start. `requestLog()` middleware for access logs. No logger abstraction                                                                    | Fastify: pino. Hono: `logger()`               |
| **Cookies**                                               | Read only                                                                                | **Yes, small**                                            | `cookie(name, value, options)` returns a `Set-Cookie` value; `HttpOnly`, `Secure`, `SameSite=Lax` by default                                                                                            | Hono: helper. Fastify: plugin                 |
| **File upload**                                           | Works: a multipart field is a `File` **[ran]**, but one 1 MiB limit covers the whole app | **Yes, small**                                            | A `maxBodySize` route option. Large files: a signed upload URL; a v5 handler cannot stream `request.body`, which is read before it runs                                                                 | Fastify: plugin. Nest: multer                 |
| **OpenAPI**                                               | CLI and Studio infer schemas from source and traffic                                     | **Yes**                                                   | `describe({ schemas: jsonSchemaOf })` adds each schema's Standard JSON Schema, bundled only if imported; `expressots openapi` writes the file. zod 4.6 provides it with no dependency **[ran]**         | Fastify, Nest: a package                      |
| **Database**                                              | Providers with `bootstrap()` / `shutdown()` already fit                                  | **Example only**                                          | Port the Postgres and Prisma examples. v4's in-memory database stays in compat                                                                                                                          | all: none in core                             |
| **Testing**                                               | `app.handler(new Request())`, `overrides`                                                | **Nothing to build**                                      | v4's `createTestApp` and matchers stay in compat                                                                                                                                                        | Hono: the same                                |
| **Health checks**                                         | A public route in the template                                                           | **Nothing to build**                                      | Readiness is one more route                                                                                                                                                                             | Nest: a package                               |
| **Studio**                                                | Map and recording work on Node                                                           | **Done for Node**                                         | Recording inside a Worker stays open, as in the RFC                                                                                                                                                     |                                               |
| **Workers**                                               | Tested in CI                                                                             | **Done**                                                  | Add `expressots new --target cloudflare` for v5                                                                                                                                                         |                                               |
| **Bun, Deno**                                             | `app.handler` should work; no CI                                                         | **CI job**                                                | Run micro's suite on both, or do not claim them                                                                                                                                                         | Hono tests both                               |
| **Lambda**                                                | No adapter                                                                               | Later                                                     | `micro/lambda`. Until then `awsLambdaAdapter` in `adapter-express`                                                                                                                                      | Hono has one                                  |
| **Static files**                                          | None                                                                                     | Later                                                     | `serveStatic()` in `micro/node`. Until then the fallback, or a CDN                                                                                                                                      |                                               |
| **Sessions**                                              | None                                                                                     | Later                                                     | An `Authenticator` that reads a cookie; no session store in core                                                                                                                                        |                                               |
| **WebSockets**                                            | None; v4 has none either **[read]**                                                      | Later                                                     | On Node, `serve()` returns the `Server`, so `ws` attaches to it                                                                                                                                         | Fastify plugin; Nest gateways                 |
| **Compression, views, lazy modules, content negotiation** | None                                                                                     | No                                                        | Proxy or CDN for compression; compat for the rest                                                                                                                                                       |                                               |

**Speed.** Middleware that sets a header turns micro's light response into a real `Response`. Five headers cost about **25 µs** per request that way, and about **3 µs** when written straight to the light response (39 → 64 against 42 µs) **[ran]**. So `LightResponse.headers` must accept `set`, `append`, `get` and `has` without building a `Response`. That is a Node-only change, adds nothing to a Worker, and speeds up everyone's middleware. Without it, `secureHeaders()` fails test 1.

**Bundle.** The v5 Worker is 16.79 KiB of 17 **[ran]**: 212 bytes left. Middleware an app does not import costs nothing. What must live in the core:

| Change                                                                | gzip, estimated from stand-in code |
| --------------------------------------------------------------------- | ---------------------------------- |
| D1                                                                    | about 60 B                         |
| Default headers inside `createApp()`                                  | about 190 B                        |
| `maxBodySize` per route, `clientAddress`, `describe({ schemas })`, D2 | not estimated                      |

D1 and default headers together do not fit. That is why headers are a line in the template and not a default ([Q4](#7-decisions)).

## 3. Breaking changes

"Upgrade" is `expressots upgrade`, whose design is separate. 5.0.0 needs three things from it: it writes the alias line, it does the rewrites below, and it lists what it did not rewrite. The one-line path does not depend on it, so a late upgrade tool delays the launch message, not the packages.

### For a v4 project that takes the one line

| Change                                                                                                                                                                                                                                                            | What handles it                                                                                                                       |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `@expressots/core` is v5                                                                                                                                                                                                                                          | Tombstones (EXP1012) name the alias line; Upgrade writes it                                                                           |
| `adapter-express` left below 5: two copies of v4's core, and no warning                                                                                                                                                                                           | EXP4018, at the start and in `check`                                                                                                  |
| `adapter-express` needs core as a peer                                                                                                                                                                                                                            | Every template already lists core                                                                                                     |
| An error with no handler answers a problem document in production, not Express's HTML page                                                                                                                                                                        | Announced in the 4.x changelog. EXP2002 says it today. `setErrorHandler()` still wins                                                 |
| The banner is JSON in production                                                                                                                                                                                                                                  | An environment variable restores text; log parsers gain                                                                               |
| `AppFactory` tombstone and `setEngine()` removed, as announced                                                                                                                                                                                                    | Compile error; `this.Middleware.render()`                                                                                             |
| Node 20 dropped (end of life since April 2026)                                                                                                                                                                                                                    | `engines`; `check` says so ([Q3](#7-decisions))                                                                                       |
| Test helpers that did nothing now throw: `attach()`, a mock without a value, an SQL `UPDATE`; and a missing snapshot fails when `CI` is set                                                                                                                       | Follow the `Fix:` line; commit the snapshot files                                                                                     |
| In tests, `cleanup()` and `close()` put back all of `process.env`, also `NODE_ENV` and what the application set                                                                                                                                                   | Set what the next test needs in its own `env`                                                                                         |
| In tests, `cleanup()` and `close()` run the providers' `shutdown()` and `serverShutdown()`                                                                                                                                                                        | Nothing to do, or `createTestApp(App, { shutdown: false })`                                                                           |
| When a dependency or a deactivation fails after another one did, the later error is logged and the process goes on. It was an unhandled rejection                                                                                                                 | Nothing to do                                                                                                                         |
| A class with its own `@unmanaged()` before a parameter that the container fills, or with undecorated parameters below a base class that has `@unmanaged()`, is refused at the start (EXP1002). It got its arguments one place too far to the left, or `undefined` | Move the `@unmanaged()` parameters to the end, or add `@inject()`, as the `Fix:` line says                                            |
| With `problemJson`, a refused upload, rate limit, format or DTO no longer repeats `error`, `message`, `errorMessage` and `DTO` beside the members of the problem document                                                                                         | Read `detail`, `errors` and `availableTypes`. Without `problemJson` the answers stay as they were                                     |
| In production, the text of an error with a 4xx `status` that is not an `AppError` (nor `expose: true`) is no longer sent, nor its `details`, `errorCode` and `validationErrors`. The status stays, and the log has the error. Development shows the text          | Throw `new AppError(message, status)`, or set `expose: true` on an error whose text is meant for the client, such as one of a library |
| `ValidateDTO()`, or a route validated by a class with rules, without class-validator or class-transformer refuses the start                                                                                                                                       | EXP3002; install both packages                                                                                                        |
| A class with a custom scope (`@provideInScope()`, `inScope()`, …) refuses the start                                                                                                                                                                               | EXP4013 names every class; `@provideSingleton()` with the tenant's or user's id in each call                                          |
| `SecurityContext`, `ISecurityContext`, `PermissionPreloaderMiddleware` and `defaultAuthorizationConfig` removed                                                                                                                                                   | Compile error; load permissions in `getUser()`, answer in the principal's `hasPermission()`                                           |
| `enableCaching`, `enablePreloading`, `scopeExtractors`, `defaultGuardPriority` removed; they never had an effect                                                                                                                                                  | Compile error; in JavaScript a development warning names each and its replacement                                                     |
| A subclass of `PermissionGuard` that the container makes asks the principal; it refused everybody                                                                                                                                                                 | Nothing to do; check who the principal's `hasPermission()` lets in                                                                    |
| A class that extends `GuardCache` and overrides a method refuses the start                                                                                                                                                                                        | EXP4019; implement `IGuardCache`                                                                                                      |

### For code that moves to v5

| Change                                                                                                                                   | Silent?                   | What handles it                                                                     |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- | ----------------------------------------------------------------------------------- |
| **Default status is 200 for every method.** v4: POST 201, PUT / PATCH / DELETE 204 **[ran, read]**                                       | **Yes**                   | Upgrade writes `status` on every such route. The most likely thing to break clients |
| **No `ETag` or 304** (Express adds them) **[ran]**                                                                                       | **Yes**                   | Upgrade reports it once. Not planned: hashing every body fails test 1               |
| **`?a[b]=1` is the key `a[b]`**, not a nested object **[ran]**                                                                           | **Yes**, without a schema | Upgrade reports bracket keys it finds; a `query` schema answers 400                 |
| **A returned string is `text/plain`** (D3; v4 sends HTML)                                                                                | **Yes**                   | Upgrade reports handlers that return strings                                        |
| **Body limit is 1 MiB**; the "api" preset allowed 10 MB                                                                                  | On large bodies           | 413 names the limit; Upgrade carries the old limit over                             |
| `@provide(X)` → `@provide()`; same scope                                                                                                 | No                        | Upgrade                                                                             |
| Constructor `@inject(X)` → `inject(X)` field                                                                                             | No                        | EXP1005 at import **[ran]**; Upgrade                                                |
| Parameter decorators → the handler's object                                                                                              | No                        | Compile error; Upgrade                                                              |
| `@Get`, `@Http(n)`, `CreateModule`, `@OnEvent`                                                                                           | No                        | Compile error; Upgrade                                                              |
| Guard decorators → `guards` in the route's options                                                                                       | No                        | Compile error; Upgrade for built-in guards, report for custom ones                  |
| `await principal.isInRole()` → plain data; `isAuthenticated()` gone                                                                      | No                        | Compile error for `isAuthenticated()`; the other still works                        |
| `AppError(message, status, service, options)` → three arguments                                                                          | In JavaScript             | Compile error in TypeScript; Upgrade                                                |
| `AuthProvider` → `Authenticator`, `undefined` for anonymous                                                                              | No                        | Upgrade reports it: a human must check it                                           |
| A controller that keeps state on `this`                                                                                                  | At the first write        | It is frozen and throws; Upgrade lists each one                                     |
| yup and class-validator schemas                                                                                                          | Depends on the library    | Works if it is a Standard Schema; otherwise Upgrade reports it                      |
| `@response()`, `@next()`, Express middleware, `provideInScope`, permissions, exception filters, views, lazy modules, content negotiation | No                        | No v5 form. Upgrade reports each; it stays on compat behind the fallback            |

`check` should print the rows marked silent as notes while a project has both `adapter-express` and v5 routes.

## 4. The token gap to Express

| 15 runs each **[bench]** | Express   | v5        | Ratio    |
| ------------------------ | --------- | --------- | -------- |
| Tokens                   | 1,560,102 | 2,742,164 | 1.76     |
| Turns                    | 64        | 99        | **1.55** |
| Tokens per turn          | 24.4k     | 27.7k     | 1.14     |
| Output tokens            | 35,368    | 47,043    | 1.33     |
| Cost                     | $1.23     | $1.72     | 1.40     |

At Express's 64 turns, v5 would be 14% above it, not 76%. v5's `AGENTS.md` is 2.7 KB longer (about 0.7k tokens a turn), which explains about 6% of the gap. So **cut turns, not words**.

Suspects, unproven, because transcripts keep only the final answer:

| #   | Suspect                                                                                                                               | Sign in the data                                                                                | Change to try                                                        |
| --- | ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| T1  | `AGENTS.md` describes a route in prose and shows **no code**. Express's shows a whole route. The agent may read `.d.ts` files instead | More turns on 4 of 5 tasks, by median                                                           | One complete controller, with `params`, `body`, a guard and an error |
| T2  | "Run `check` after a change" is one more turn beside `build` and `test`                                                               | `build-admin-delete`: exactly 8 turns, three times                                              | `npm test` runs `check` first; drop the instruction                  |
| T3  | Authentication takes a class, `createApp()` options, a guard and a module                                                             | The guard tasks cost most: 8.7 turns against 5.3, 3.3 files against 1.7 (`build-api-key-guard`) | `authenticate` also accepts a plain function                         |
| T4  | One controller needs its own module file                                                                                              | `build-admin-delete`: 6.3 files against 5.7                                                     | `createApp([UserModule, HealthController])`                          |
| T5  | Every handler states its type twice, and a mismatch starts with TS1241                                                                | Output tokens +33%                                                                              | A helper type, the RFC's own follow-up                               |
| T6  | The model knows Express and not v5                                                                                                    | `build-audit-log`, with the least new API, is level (103k against 98k)                          | Only time and public code fix this                                   |

**Measure first, in this order:**

1. The harness records each turn's tool name and target (file or command, no contents). Label turns as read, `node_modules` read, edit, check, build / test or fix. Rerun v5 and Express.
2. Fix the harness's cache by commit, as the 22 December report asks.
3. Change one thing at a time. Five rounds of five tasks cost about $3 per variant at the prices above. Keep a change only if the ranges of turns do not overlap or it wins on four of five tasks. **Done for T1 to T4 on 26 December 2026; the result is below.**
4. Add Hono and NestJS, a second agent, and a task that Express fails.

**Result of T1 to T4, 26 December 2026.** The series [`v5-t1-t4`](https://github.com/expressots/benchmark/pull/11) ran each change alone against the same baseline: five rounds of five tasks each, with Claude Sonnet. All 125 runs passed. A round is all five tasks once.

| Variant                 | Turns per round, median (range) | Tokens per round, median | Tasks won of 5 | Decision              |
| ----------------------- | ------------------------------- | ------------------------ | -------------- | --------------------- |
| `v5-main`, the baseline | 34 (26–39)                      | 982,944                  |                |                       |
| T1                      | 29 (28–34)                      | 844,409                  | 2              | Kept, as an exception |
| T2                      | 34 (30–42)                      | 970,427                  | 1              | Kept, as an exception |
| T3                      | 33 (28–34)                      | 950,556                  | 2              | Taken out             |
| T4                      | 33 (25–38)                      | 970,244                  | 1              | Taken out             |

**No proven gain for any of the four.** Every range overlaps the baseline's, and none won four tasks. That is not proof of no effect: five rounds are too few to show a small one. The maintainer decided:

- **T1 stays (#1128), as an exception to the rule.** It is only guidance, it is easy to undo, and it had the best trend.
- **T2 stays (#1127), as an exception to the rule.** It saved no turns. It stays because it catches wiring mistakes when the tests run.
- **T3 goes (#1165).** Agents did use it: in `build-admin-delete`, 4 of 5 runs gave `authenticate` a function. It still brought no proven gain, and a second way to write one thing has its own cost. 4.6.1 and 4.6.2 take a function, so one given now stops the start with EXP1007, which names the class to write.
- **T4 goes (#1164).** All 5 runs of `build-admin-delete` listed `HealthController` directly, but all 10 runs of `build-audit-log` and `build-orders` still wrote a module. So there were two ways side by side, with no proven gain. It was never published. EXP4006, which came with it, stays: it names an entry of `createApp([...])` that is no module.

**Target for 5.0.0:** within 25% of Express, proposed. It decides the wording, not the release.

### What the launch may claim

| Claim                                                                  | Status                                                                                                              |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| "54% fewer agent tokens than ExpressoTS 4.4"                           | **Yes** **[bench]**: one agent, one model, five tasks. Say so                                                       |
| "v5 passed 15 of 15 tasks; 4.4.1 failed 2, both only in the built app" | **Yes** **[bench]**                                                                                                 |
| "No third-party runtime dependencies"                                  | **Yes, once core is split.** Today `reflect-metadata` is one                                                        |
| "A handler that disagrees with its route's schemas does not compile"   | **Yes**, with standard decorators. Not the RFC's "a wrong program does not compile"                                 |
| "The structure of NestJS at the speed of Fastify"                      | **Not yet.** The RFC has micro at 29.3 / 43.9 µs against Fastify's 25.1 / 35.9, and v5 is not in the HTTP benchmark |
| "A guarded route at or below Hono"                                     | **Not yet.** "About what Hono costs" is in a changeset, not in the benchmark                                        |
| "The fewest agent tokens"                                              | **No**                                                                                                              |

## 5. Security defaults

| Topic           | Settled (RFC, code)                                                                                                            | Proposed for 5.0.0                                                                                                                                                                                                                                                        |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Deny by default | `guards: [requireAuth()]` in the template; `public: true` opens a route; guards with no authenticator stop the start (EXP1007) | Keep it in the template. As a framework default, a first hello-world would fail with EXP1007. `check` lists unguarded write routes, also when the app has no authenticator                                                                                                |
| Refusals        | 401 with `WWW-Authenticate`, `no-store`, no role names, guards before schemas                                                  | No change                                                                                                                                                                                                                                                                 |
| Caller          | Plain data; `undefined` when anonymous                                                                                         | No change                                                                                                                                                                                                                                                                 |
| Errors          | Problem documents; no detail in production; values never echoed                                                                | Fix D2: one environment rule, micro's                                                                                                                                                                                                                                     |
| Headers         | Nothing                                                                                                                        | `secureHeaders()` in the template: `nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy: same-origin`. A handler's own header wins. HSTS and CSP are opt-in: the first belongs to whoever ends TLS, the second to HTML |
| CORS            | `middleware: [cors()]`                                                                                                         | Off unless asked for. `origin` is required, never reflected. `"*"` with `credentials: true` stops the start (EXP4006)                                                                                                                                                     |
| Body limit      | 1 MiB, then 413 (Fastify has the same)                                                                                         | Keep it; raise it per route                                                                                                                                                                                                                                               |
| Strings         | "Sent as text"                                                                                                                 | `text/plain` (D3). HTML takes a `Response`                                                                                                                                                                                                                                |
| Client address  | Nothing                                                                                                                        | The socket's. `X-Forwarded-For` counts only with `trustProxy`                                                                                                                                                                                                             |
| Cookies         | Nothing                                                                                                                        | `HttpOnly`, `Secure`, `SameSite=Lax`                                                                                                                                                                                                                                      |
| Fallback        | Nothing                                                                                                                        | `check` warns that guards do not cover it                                                                                                                                                                                                                                 |

## 6. Plan

One row is one PR. PRs 1 to 5 and 7 can go into 4.6.0, since the preview is not released.

| #     | PR                                                                                                                                                                                | Needs                | Blocked on          |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | ------------------- |
| 1     | micro: errors are answered inside the chain (D1)                                                                                                                                  |                      | nothing             |
| 2     | core/next: one environment rule (D2)                                                                                                                                              |                      | nothing             |
| 3     | micro/node: headers on the light response without a `Response`                                                                                                                    |                      | nothing             |
| 4     | micro/node: `serve()` handles signals (D4)                                                                                                                                        |                      | nothing             |
| 5     | micro/node: `serve(app, { fallback })`                                                                                                                                            |                      | nothing             |
| 6     | Withdrawn from this plan; tracked separately                                                                                                                                      |                      |                     |
| 7     | Returned strings are `text/plain` (D3)                                                                                                                                            |                      | Q6                  |
| 8     | benchmark repo: record tool calls; v5 in the HTTP suite                                                                                                                           |                      | nothing             |
| –     | **Release 4.6.0**                                                                                                                                                                 | 1–5, 7, its own gate | maintainer          |
| 9     | `micro/middleware`: `secureHeaders()`, `cors()`                                                                                                                                   | 1, 3                 | Q4                  |
| 10    | `clientAddress`, `trustProxy`, `rateLimit()`                                                                                                                                      | 1                    |                     |
| 11    | JSON error and start lines, `requestLog()`                                                                                                                                        | 1                    |                     |
| 12    | `maxBodySize` per route; `cookie()`                                                                                                                                               |                      | Q4 if over the gate |
| 13    | `defineEnv()` (a new EXP code; 4004 to 4006 are taken)                                                                                                                            |                      |                     |
| 14    | `describe({ schemas })` and `expressots openapi` for v5                                                                                                                           |                      | Q4 if over the gate |
| 15    | T1–T4, one PR each, then the benchmark. Done: T1 and T2 stay, T3 and T4 are taken out (section 4)                                                                                 | 8                    | nothing             |
| 16    | CI: micro's suite on Bun and Deno                                                                                                                                                 |                      |                     |
| 17    | Create `@expressots/compat`: file moves only                                                                                                                                      | 4.6.0                | Q1                  |
| 18    | Flip core: root exports v5, tombstones, `adapter-express` peer. CI builds example 01 through the alias on npm, pnpm, Yarn and Bun                                                 | 17                   | Q1, Q3              |
| 19    | compat / adapter: problem documents and JSON banner in production; announced removals                                                                                             | 18                   |                     |
| 20    | CLI: `new` writes v5, `--compat` writes v4, `--preview` stays as an alias. Generators tell v4 from v5 by the `adapter-express` dependency, unless the config says `preview: "v5"` | 18                   |                     |
| 21    | Templates: application, events and micro on v5; `AGENTS.md`, `llms.txt`, preview flags off the error codes                                                                        | 9–14, 20             |                     |
| 22–24 | Examples, five per PR: v5 versions; v4 versions kept on the 4.x branch                                                                                                            | 21                   |                     |
| 25    | `expressots upgrade`, in its own series, tested on the 15 v4 examples                                                                                                             | 5, 18                | its own design      |
| 26    | Docs site: v5 as current, 4.x as a version, a migration page with section 3's tables                                                                                              | 21                   |                     |
| –     | **5.0.0-rc**, benchmark run, then **5.0.0**                                                                                                                                       | all                  | Q8                  |

PRs 17 to 24 go to `main`, which is 5.0 from PR 17 on. 4.6 lives on the branch `4.x` and is released from there. Each PR carries its changeset, tests and docs, and reports µs, KiB and tokens where it touches them.

## 7. Decisions

The maintainer accepted every recommendation below on 22 December 2026, and changed number 8 on 25 December.

1. **Is it `@expressots/compat` for v4's core only, with `adapter-express` keeping its name?** Recommended: yes. It is what makes the one-line change possible.
2. **How long is 4.x supported?** Recommended: security and serious bug fixes for 12 months after 5.0.0, and compat through all of 5.x.
3. **Drop Node 20 in 5.0.0?** Recommended: yes, `>=22`. Node 20 is past its end of life, and a major is the time to do it.
4. **The bundle gate has 212 bytes left. Should security headers be a framework default, which needs a higher limit?** Recommended: no. Keep 17 KiB and put `secureHeaders()` in the template. If PRs 12 or 14 do not fit, they come back to you with a measurement.
5. Withdrawn from this sketch; tracked separately.
6. **Send returned strings as `text/plain`?** Recommended: yes, before 4.6.0 freezes the behaviour. In bare micro too, or the two differ.
7. **May `authenticate` take a function, and `createApp()` a bare controller (T3, T4)?** Each is a second way to do something. Recommended: only if the benchmark shows fewer turns. **Answer, 26 December 2026: no.** The benchmark shows no proven gain for either, so both are taken out before 5.0.
8. **What gates 5.0.0?** Changed by the maintainer on 25 December 2026: no waiting time. 5.0.0 follows the release candidate as soon as our own checks pass, and it is released only when the framework is secure, token efficient, AI aware, and the most performant compared with its competitors. As before: every v4 example builds through the alias; the v5 examples pass; a guarded route at or below Hono in the HTTP benchmark; the token result published whatever it is.
9. **Which defaults for the rate limit in the template?** v4's preset has 100 requests a minute per client. Recommended: the same number, on sign-in routes only. A global limit surprises people behind one address.

## Appendix: what was run

On this branch, Node 22.24, 8 cores. The scripts were throwaway and are not committed.

| Check            | How                                                                                                                                                               |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Baseline         | `pnpm build` passes; `core/src/next` tests pass with legacy decorators (46). The full suites were not run: no code changed                                        |
| Bundle           | `pnpm measure` in `packages/micro/test/workerd`: 16.79 KiB gzip, 12.22 KiB minified. Additions were estimated by appending stand-in code to that bundle           |
| Alias            | Core, compat and adapter packed as trial 5.0.0 tarballs and installed with `file:` in a copy of example 01; `tsc`, start, and one file mixing both APIs           |
| Install size     | `npm install` of packed tarballs, `du`. The 5.0.0 size is that of the trial core, which still carries v4's `error/` folder                                        |
| Header cost      | CPU time of the server process per request, load from a second process, four rounds, medians. Rounds differ by up to 12 µs: read 3 and 25 µs as sizes, not digits |
| D1–D4, defaults  | Requests against a v5 application                                                                                                                                 |
| Tokens           | Computed from the 45 run files of 22 December                                                                                                                     |
| Other frameworks | Hono's and Fastify's documentation for header and body-limit defaults; the rest of the "Others" column is from general knowledge                                  |
