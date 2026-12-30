<div align="center">
  <a href="https://expresso-ts.com">
    <img src="https://raw.githubusercontent.com/expressots/expressots/main/packages/core/media/expressots.png" alt="ExpressoTS" width="120">
  </a>

  <h1>@expressots/adapter-express</h1>

  <p>Express HTTP adapter for ExpressoTS. Connects the framework core to the Express.js server engine.</p>

  <p>
    <a href="https://www.npmjs.com/package/@expressots/adapter-express"><img src="https://img.shields.io/npm/v/@expressots%2Fadapter-express/next?style=flat-square&color=181717&logo=npm&logoColor=white" alt="npm"></a>
    <a href="https://github.com/expressots/adapter-express/blob/main/LICENSE.md"><img src="https://img.shields.io/badge/License-MIT-blue?style=flat-square&color=181717" alt="License"></a>
    <a href="https://discord.com/invite/PyPJfGK"><img src="https://img.shields.io/badge/Discord-join-5865F2?style=flat-square&logo=discord&logoColor=white" alt="Discord"></a>
    <a href="https://github.com/expressots/adapter-express/actions"><img src="https://img.shields.io/github/actions/workflow/status/expressots/adapter-express/build.yaml?branch=main&style=flat-square&logo=github&label=build" alt="Build"></a>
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
npm i @expressots/adapter-express
```

## What This Package Does

This adapter bridges ExpressoTS Core and Express.js. It provides the HTTP server implementation, route registration, middleware pipeline, and the `App` class that wires everything together. Install it alongside `@expressots/core` to run ExpressoTS on Express.

## Quick Look

```typescript
import { AppExpress } from "@expressots/adapter-express";
import { AppContainer, CreateModule, bootstrap } from "@expressots/core";
import { AppController } from "./app.controller";

export class App extends AppExpress {
  private readonly container: AppContainer = this.configContainer([CreateModule([AppController])]);

  async configureServices(): Promise<void> {
    // register middleware, interceptors, error handlers
  }
}

void bootstrap(App); // starts on process.env.PORT or 3000
```

`bootstrap()` builds the container, runs `globalConfiguration()` and `configureServices()`, opens the port, runs `postServerInitialization()` and then the providers' `bootstrap()`, and wires graceful shutdown on SIGINT / SIGTERM.

### When the start fails

`bootstrap()` logs `Bootstrap failed: <reason>` and rejects with the error. An error about the environment (a missing `.env` file or variable, EXP4008) comes before the application is built and is only rejected, not logged, so print what you catch. Output is held back during a start so that the banner comes first; when the start fails, or the process ends before the banner, it is printed then, in order. So this always shows the reason:

```ts
bootstrap(App).catch((error) => {
  console.error(error);
  process.exit(1);
});
```

Prefer `process.exit(1)` to `process.exitCode = 1`: when `postServerInitialization()` or a provider's `bootstrap()` fails, the port is already open and keeps the process running.

## Ready before the port opens

The port is open before `postServerInitialization()` and the providers' `bootstrap()` run, so a request can arrive before a provider is ready. A `bootstrap()` that still runs after 10 seconds is named in the log, once, and the start goes on waiting for it.

If your providers must be ready first, start without a port in `App`:

```typescript
async listen(...args: Parameters<AppExpress["listen"]>) {
  await this.getRequestListener(); // runs the hooks; a failing one stops the start here
  return super.listen(...args); // opens the port
}
```

Connections are then refused until every hook has ended. A `bootstrap()` that waits for a promise that never settles, with nothing else open, ends the process with status 0 and no message, because no port keeps it running (under a top-level `await`, Node warns and the status is 13).

What else differs from `listen()` alone:

- `getHttpServer()` throws in `postServerInitialization()`, so attach WebSockets after `listen()`.
- The Studio agent does not start.
- With `NODE_ENV=test` and no `bootstrap(App)`, so under `createTestApp()` too, the environment is `test` and not `development`: `isDevelopment()` is false.
- The banner comes when the port opens, as before, but its startup time counts only that.

## Many requests on one connection

A connection starts at most 64 requests in a turn of the event loop, and the other connections are served in between, so one client cannot take up the whole server. It holds at most 16 MiB of answers that wait for the one before them to be sent; with more it is closed, and a warning says so once. The server sends the answer under way first; a client that is still sending may not get all of it. This holds for `AppExpress`, `micro()` and `createMicroAPI()`, and there is nothing to set.

A server you open yourself, with `getRequestListener()` or `micro().getApp()`, does not have this. Let the application `listen()` itself, or give the listener to `serve()` of `@expressots/micro/node` as its `fallback`, where a v5 application runs next to it.

## Behind a proxy

Behind a load balancer or a reverse proxy every request comes from the proxy's address, so a rate limit counts all clients as one. Say what is in front, in `globalConfiguration()` or `configureServices()`:

```typescript
this.setTrustProxy(1); // the number of proxies, or all their addresses: ["10.0.0.0/8"]
```

- `req.ip` is then the client. `X-Forwarded-For` is read from its right end, so a client that sends the header itself cannot choose its address. The number must be right: with one too many it can.
- `req.protocol` and `req.hostname` follow `X-Forwarded-Proto` and `X-Forwarded-Host` as they arrive, so the proxy must overwrite or remove both.
- A value that would trust everyone, such as `true` or `["0.0.0.0/0"]`, is refused with `EXP4006`.
- It reads the header as v5's `trustProxy` does. That differs from Express's own `trust proxy` setting where an entry has a port (left out here) or is no address, and where there are fewer entries than proxies: `req.ip` is then the last address that is certain.
- `serve()`'s `trustProxy` is for the v5 half only: a v4 `fallback` needs this call too.

## Behind a v5 application

While an application moves to the v5 preview a module at a time, `getRequestListener()` starts the v4 half without a port, and v5's `serve()` hands it every request no v5 route matches. `src/env.ts` holds `loadEnvSync()` from `@expressots/core` and is the first import of `src/main.ts`, because `./app` calls `createApp()` while it is loaded:

```typescript
import "./env"; // stays first, with the empty line: loads .env before any other file

import { serve } from "@expressots/micro/node";
import { App, app } from "./app"; // App extends AppExpress; app is createApp([...])

async function main() {
  const v4 = new App();
  await serve(app, { port: process.env.PORT ?? 3000, fallback: await v4.getRequestListener() });
}
void main();
```

- It runs all that `bootstrap(App)` runs except reading `.env` files (`loadEnvSync()` does that), and rejects with the same errors, before `serve()` opens a port. `postServerInitialization()` runs before the server exists: `getHttpServer()` throws there, so attach WebSockets to the server `serve()` returns.
- `serve()` handles the signals and stops both halves, v5 first, then v4's `shutdown()` and `serverShutdown()`: on a signal, when its server is closed, and when it fails to start. After a signal the exit status is 1 if either half failed to stop; a v4 provider whose `shutdown()` fails is only logged, as with `bootstrap()`. To try again after a `serve()` that failed, make a `new App()`.
- A SIGTERM or SIGINT while v4 still starts waits for that start, 5 seconds at most, runs v4's shutdown hooks and ends the process: with 0, or with 1 when the start or a hook failed. A second signal ends it at once. If your own code listens for the signal, it alone decides: the start goes on, and nothing is stopped.
- `v4.stop()` runs every hook and closes the server also when a hook fails. A provider's error is logged; one from `serverShutdown()` rejects `stop()`. It does not wait for a start that still runs.
- `serve()`'s `shutdown.timeout` covers both halves together. Within it, v4 still gives its providers, then `serverShutdown()`, 5 seconds each, and goes on without a word when that is over.
- Give `serve()` the listener itself: it cannot stop what is behind a function around it. With `toNodeHandler()` or your own server, call `v4.stop()` yourself. Calling it as well does no harm: the hooks run once.
- Studio is `serve()`'s too, so `setStudio()` has no effect here.
- The application starts once: a second call returns the same listener, and a later `listen()` opens a port for the application that is already started.

## Environment

`bootstrap()` sets it. An application started with `listen()` alone takes it from `NODE_ENV`, or is in `development` when that is not set. In 4.x it is in `development` with `NODE_ENV=test` too; 5.0 will follow `test`, as `getRequestListener()` does already.

## Validation

Each parameter of a handler is validated on its own: by the schema its decorator names, otherwise by the type it has.

```ts
@Post("/")
create(@validatedQuery(PageDto) page: PageDto, @body() dto: CreateUserDto) {} // validates both
```

A type is read when a validator knows its class, such as one with class-validator rules. Primitive types and classes without rules are passed on as they are, and `autoDetection: false` reads no types at all.

- A type alone, without a named schema in the handler: the parameter gets what `class-transformer` makes of the value, an instance of the class with converted fields.
- A type beside a parameter that names a schema, such as `dto` above: the value is checked by the rules of the class, and one that breaks them gets 400. The parameter gets the value as it arrived: a query value stays text, and no field is converted or left out. Of `defaultOptions`, `group`, `partial` and `abortEarly` count for the check. There is no smart detection.

The rules need `class-transformer` beside `class-validator`. When it is missing, a request for a class alone is refused with 500, and a class beside a named schema is not checked: the start says so with the warning `EXP3002`, in every environment.

## Requirements

- Express 5 (the adapter targets the Express 5 API; body parsing uses the Express 5 native parsers)
- Node.js >= 20.19.0
- `@expressots/studio-agent` is an optional peer dependency: install it to enable ExpressoTS Studio integration, or omit it with no impact on the adapter.
- `@FileUpload()` and `Middleware.upload()` need `multer` 2 or newer, which your application installs.

## Preview modules

The `micro-api` module (gateway, service-mesh, serverless, queue) is preview quality: its APIs may change. Use it for experimentation, not production-critical paths.

### Gateway proxy

The caller of a `ServiceProxy` gets the service's headers, without those about the connection between the two: `Connection` and the headers it names, `Keep-Alive`, `Trailer`, `Transfer-Encoding`, `Upgrade` and the like.

### Cloudflare binding providers

On Cloudflare Workers, a micro app can resolve its bindings (KV, D1, R2, Queues) through typed tokens instead of reading `env` by name in every handler:

```ts
import {
  cloudflareAdapter,
  cloudflareBindings,
  type CloudflareRequest,
  micro,
} from "@expressots/adapter-express";

interface Env {
  SETTINGS: KVNamespace;
  DB: D1Database;
}

const bindings = cloudflareBindings<Env>();
const Settings = bindings.kv("SETTINGS");
const Database = bindings.d1("DB");

const app = micro<CloudflareRequest<Env>>({ showBanner: false, studio: { enabled: false } });

app.get("/theme", async (req) => ({
  theme: await req.services.get(Settings).get("theme"),
}));

app.get("/items", (req) => req.services.get(Database).prepare("SELECT * FROM items").all());

export default cloudflareAdapter<Env>(app);
```

- `bindings.kv`, `bindings.d1`, `bindings.r2` and `bindings.queue` return frozen tokens, memoized by kind and name. Tokens carry only a name and a kind, so creating them at module scope is safe on Workers.
- `req.services.get(token)` reads the binding from the current request's `env` every time; nothing is cached across requests. `req.services.has(token)` reports whether the binding is present. `req.cloudflare.env` remains available for direct access.
- A binding absent from `env` raises `CloudflareBindingNotFoundError` (`code: "EXPRESSOTS_CLOUDFLARE_BINDING_NOT_FOUND"`), which flows through the app's error handler like any other error. Inherited object properties such as `toString` are never treated as bindings.
- Binding kinds are matched structurally against Cloudflare's runtime interfaces (for example, a KV namespace is recognised by `getWithMetadata`). With an explicit `Env`, each factory accepts only the names whose value matches its kind, and a value matching more than one kind is rejected as ambiguous. Without an `Env` type, any string is accepted, for applications whose bindings are configured dynamically.

The providers are verified inside workerd against Miniflare's KV, D1, R2 and Queue implementations, and a bundle gate keeps their cost under 1 KiB gzip; both run in CI from `test/cloudflare-bindings-worker`.

### Gateway proxy and service client

`ServiceProxy` (gateway):

- The path that `pathRewrite` returns goes to the service as it is, with encoded characters such as `%20` and `%2F`. It has to start with a single `/`, be decodable and have no `.` or `..` segment, encoded or not, also not before a `;`. Any other path is answered with 400. An empty path is `/`.
- A redirect inside the service is followed, as `fetch` does it. One that leads to another origin, or to a path that would be answered with 400, goes to the caller with its `Location`.
- No connection and no answer in time are retried and count for the circuit breaker. Every answer of the service goes to the caller, a 5xx too.

`ServiceClient` (service-mesh):

- A path stays on the origin of `baseUrl`; one that leads elsewhere is refused with an error. Put each value into a path with `encodeURIComponent()`: ``client.get(`/users/${encodeURIComponent(id)}`)``.
  For an absolute URL of another service, create a `ServiceClient` with its `baseUrl`.
- Redirects are followed. One to another origin is sent without the headers of the configuration and of the call; a 307 or 308 sends the body there, as `fetch` does. From `http` to `https` on the same host, with the default ports, the headers are sent, without those `fetch` removes, such as `Authorization`.
- No connection, no answer in time and a 5xx are retried and count for the circuit breaker. A 408, a 429 and a failure after a redirect to another origin are retried and do not count. Any other 4xx is thrown at once and does not count.

With a `CircuitBreaker` of your own, `execute(fn, isFailure)` counts only the errors for which `isFailure` returns `true`; without `isFailure` every error counts.

### Middleware of `createMicroAPI()`

`Middleware.add()` takes a function, `{ path, middlewares }` or an `ExpressoMiddleware`, and runs them in the order they were added. The start logs a warning with the name of an entry that has no `use` or `handler` method.

## Documentation

For guides, API reference, architecture patterns, and examples visit **[doc.expresso-ts.com](https://doc.expresso-ts.com)**.

## Contributing

Welcome to the ExpressoTS community. See the [Contributing Guide](https://github.com/expressots/expressots/blob/main/CONTRIBUTING.md) for how to get involved.

## Support the project

- [GitHub Sponsors](https://github.com/sponsors/expressots)
- [Star the organization](https://github.com/expressots) on GitHub
- [Discord](https://discord.com/invite/PyPJfGK)
- [Report an issue](https://github.com/expressots/adapter-express/issues)

## License

MIT. See [LICENSE](./LICENSE.md).
