---
"@expressots/core": minor
---

A preview of the v5 API in `@expressots/core/next`: the data core, the container and `createApp`, the first step of 4.6.0 (RFC #1044, design approved on 14 December).

- **An application is data.** Controllers, routes, modules and providers are plain, frozen records. `controller()` and `module()` build them directly; `@Controller`, `@Get` / `@Post` / `@Put` / `@Patch` / `@Delete`, `@Module` and `@Injectable` record the same data. The decorators work in both modes, standard and `experimentalDecorators`, and need no `reflect-metadata`. In both, the compiler checks a handler against its route's schemas.
- **A route's handler receives one object**, `{ body, params, query, request, env }`. Each part is checked against the route's schema (any Standard Schema library, such as zod) before the handler runs; a failure answers 400 with v4's validation problem document, each error naming the part it is `in`. A value is sent as JSON with the route's `status`, a `Response` as it is, and `undefined` as 204.
- **The container:** typed tokens (`token<string>("API_KEY")`), `inject()` in fields or constructors, one instance per application by default, and request and transient scopes when asked for. Every application-scoped provider is created when `createApp()` runs, so a wiring mistake stops the start with a coded `FrameworkError`: nothing provides a dependency (EXP1001), a singleton injects a request-scoped provider (EXP1003), a cycle (EXP1004), `inject()` outside the application (EXP1005), a token provided twice (EXP1006). Tests replace providers with `createApp(..., { overrides })`.
- **Life cycle:** `createApp()` does no I/O. `app.start()` runs the providers' `onBootstrap()` in dependency order; `serve()` from `@expressots/micro/node` calls it before listening, and the handler calls it on its first request on Workers and in tests. If it fails, requests answer 503 with code EXP4003 until a restart. `app.stop()` runs `onShutdown()` in reverse.
- **`app.describe()`** returns the application as versioned, JSON-safe data for `check`, `inspect` and Studio: routes, modules, providers, who needs whom, and where each was written. It never contains a provider's value.

It runs on Node, on Workers without `nodejs_compat` (tested in workerd; 12.94 KiB gzip for a three-route Worker), and with no compiler for the data style. A v5 route costs about the same per request as the same `@expressots/micro` route.
