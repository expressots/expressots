# RFC: The v5 API, standard decorators over a data core

- **Status:** Decided by the maintainer on 2026-12-12; for review before 4.6.0 work starts
- **Date:** 2026-12-05, revised 2026-12-12, amended 2026-12-14 (the data core's design and first implementation; see [Decisions](#decisions))
- **Decisions it records:** D1 in the [roadmap](https://github.com/expressots/expressots/wiki/Roadmap#decisions), refined, and the six questions the first draft asked ([Decisions](#decisions))
- **Rescopes:** #944 (decorator-based module and container declaration), whose five questions are answered [below](#answers-to-944)
- **Evidence:**
  - [expressots/benchmark#2](https://github.com/expressots/benchmark/pull/2): three v5 prototypes, their speed, the compiler's behaviour and 96 agent runs.
  - [The cross-framework run of 12 December](https://github.com/expressots/benchmark/blob/main/agent/results/2026-12-12-cross-framework.md): ExpressoTS 4.5.1 and the v5 prototype against Express, Hono and NestJS, 60 agent runs.
  - The measurements in [What the decisions rest on](#what-the-decisions-rest-on), made on 12 December.

## Summary

ExpressoTS v5 keeps the shape ExpressoTS applications have today: modules, controllers and injectable services, declared with decorators. Underneath, everything changes.

- **The core is data.** An application is a route table and a module graph made of plain values. The core needs no decorators and runs without a compiler. `inspect`, `check`, ExpressoTS Studio and an MCP server read the same data.
- **Decorators are the one style v5 teaches.** They are standard (TC39) decorators, a thin layer that only records data for the core. No `experimentalDecorators`, no `reflect-metadata`.
- **A route declares its schemas and its guards, and the compiler holds the handler to them.** A handler receives one object, `{ body, params, query, request, principal, env }`. A handler whose type disagrees with the route's schemas does not compile. Nor does one that reads the principal on a route with no guard.
- **Dependencies are asked for in fields** (`private readonly users = inject(UserService)`) from our own container. One instance per application by default, wired once at start.
- **It runs on our own fetch-native runtime,** `@expressots/micro` (4.5.0): on Node and Cloudflare Workers, where it is tested, and on any runtime with the Fetch API. There is no Express, Fastify or native server in core.

The 4.6.0 preview ships this API next to v4, opt-in, under `@expressots/core/next`. A v4 application moves to it in steps, inside one project and one process ([Coexistence and migration](#coexistence-and-migration)).

## What the decisions rest on

### Three prototypes

Three prototypes of the v5 API were built on `@expressots/micro`, each the smallest API that can build the benchmark's tasks: decorators on legacy `experimentalDecorators`, decorators on the standard, and a functional style ([benchmark#2](https://github.com/expressots/benchmark/pull/2)).

|                                                           | Legacy decorators               | Standard decorators | Functional       |
| --------------------------------------------------------- | ------------------------------- | ------------------- | ---------------- |
| Requests a second, next to bare `@expressots/micro`       | 97–100%                         | 100–101%            | 99–101%          |
| Start to first response (v4 4.5.1: 273 ms)                | 107 ms                          | 106 ms              | 100 ms           |
| A body typed without a schema, or against a different one | compiles                        | does not compile    | does not compile |
| A path parameter typed as a number with no schema         | compiles; the value is a string | does not compile    | does not compile |
| Agent tokens next to 4.5.0, Claude Code / Codex           | −42% / −63%                     | −51% / −60%         | −39% / −62%      |

- **Speed and agents do not separate the three.**
- **Safety separates the legacy style from the other two.** A standard method decorator is checked against the method it decorates, so a route decorator can require the handler to accept what the schemas produce.

### Decorators are at Stage 2.7

In May 2026 TC39 moved Decorators and Decorator Metadata from Stage 3 back to Stage 2.7, because no engine has committed to implementing them ([proposals list](https://github.com/tc39/proposals)). TypeScript compiles standard decorators today, as do esbuild (`tsx`), `ts-jest` and Bun. But the design may still change, no engine runs them natively, and their emitted helpers are larger than legacy decorators'.

That is why the core is data and the decorators are a layer over it. A change in the proposal changes that layer, about 55 lines in the sketch below, and nothing else. The core and the data it holds stay as they are.

### A data core with a decorator layer, sketched

A sketch built on 12 December: a core of about 280 lines with no decorators, a decorator layer of about 55 lines, and one controller written in both styles over the same services.

| Check                                               | Data style                                                 | Decorator style        |
| --------------------------------------------------- | ---------------------------------------------------------- | ---------------------- |
| Five requests (404, create, read, bad id, bad body) | same answers                                               | same answers           |
| Route table and dependency graph read as data       | identical                                                  | identical              |
| Cost per request through `app.handler`, GET / POST  | 18.5 µs / 31.9 µs                                          | 18.3 µs / 32.2 µs      |
| Runs in Node with no compiler                       | yes                                                        | no                     |
| Three planted mistakes                              | all fail to compile                                        | all fail to compile    |
| What the compiler says                              | the mismatch itself ("string is not assignable to number") | TS1241, then the types |
| Compiled size of the controller file                | 981 bytes                                                  | 4,647 bytes            |

The decorator style costs nothing per request: decorators run once, when a class is defined. What it costs is a compile step, larger output, and a less direct first line of error.

### Agents: v4 is far behind, and the prototype is not yet level

The four build tasks, three runs each, with Claude Code and Sonnet, in one session on 12 December ([results](https://github.com/expressots/benchmark/blob/main/agent/results/2026-12-12-cross-framework.md)). All 60 runs passed.

| Framework                         | Turns | Tokens    | Against Express |
| --------------------------------- | ----- | --------- | --------------- |
| Express 5.2                       | 51    | 1,317,653 |                 |
| NestJS 12.6                       | 50    | 1,379,360 | +5%             |
| Hono 5.0                          | 54    | 1,423,672 | +8%             |
| v5 prototype, standard decorators | 61    | 1,788,162 | +36%            |
| ExpressoTS 4.5.1                  | 113   | 3,946,413 | +199%           |

- **The redesign is needed:** an agent spends about three times as much on 4.5.1 as on the other three.
- **The prototype is not enough:** it halves 4.5.1's cost and is still 26–36% behind. Express, NestJS and Hono are in the models' training data; v5 has to be learned in every run. The closer v5 stays to patterns agents already know, and the less there is to learn, the smaller that gap. That is one reason the taught style is decorators, close to what NestJS users write.

### The HTTP layer

CPU time of the server process per request on one pinned core, a JSON `GET` and a small JSON `POST`, medians of three rounds, 12 December. Every row but the last is one session. The last row is a second session, run next to the same micro 4.5.1 server, Fastify (25.1 / 35.9 µs) and Hono (24.3 / 40.9 µs).

| Server                            | GET, µs  | POST, µs | Installed packages |
| --------------------------------- | -------- | -------- | ------------------ |
| Bun.serve, no framework           | 13.5     | 20.9     |                    |
| `@expressots/micro` on Bun        | 14.5     | 34.8     | 1                  |
| `node:http`, no framework         | 23.0     | 32.7     |                    |
| Hono on Node                      | 24.6     | 41.4     | 2                  |
| Fastify 5.12                      | 29.1     | 36.4     | 48                 |
| `@expressots/micro` 4.5.1 on Node | 71.9     | 103.6    | 1                  |
| Express 5.2                       | 142.1    | 172.6    | 68                 |
| NestJS 12.6                       | 157.5    |          | 95                 |
| ExpressoTS 4.4 controllers        | 174.9    |          | 72                 |
| **micro with lazy Fetch objects** | **29.3** | **43.9** | 1                  |

- **micro's own code is fast:** on Bun it is within 1 µs of Bun itself.
- **On Node it pays for Fetch objects.** Building a `Request` and reading a `Response` body back cost about 24 µs of its 31 µs in-process.
- **Stand-ins fix it.** Objects that become real Fetch objects only when code touches them bring micro to 29.3 / 43.9 µs, in the range of Fastify and Hono. They answered 12 checked requests the same as 4.5.1, and sent a `Content-Length` where 4.5.1 sends every JSON body chunked.
- **v4's request path is the slowest measured.** Express is most of it. The container is a measured part: v4's per-request `createChild()` and `getNamed()` cost 7.12 µs for a controller with two dependencies, and grow with the graph.

## Goals

- A wrong program does not compile, and a failing one says how to fix it: the [claim](https://github.com/expressots/expressots/wiki/Roadmap#the-claim) 5.0 has to earn.
- The shape of an ExpressoTS application stays: an existing user, or one coming from NestJS, recognises a v5 application.
- Standard TypeScript only: no `experimentalDecorators`, no `reflect-metadata`. The core runs without a compiler.
- One runtime under every target, at the speed of the fastest Node servers measured above, with no runtime dependencies.
- An application readable as data, without starting it, by every tool.
- A migration in steps, with a tool for the mechanical part.

## Non-goals

- Two taught styles. The data style exists for tools, generated code and tests. Documentation, templates, generators and `AGENTS.md` teach decorators.
- Running a decorated application without a compiler. Node's type stripping does not transform decorators. The core and data-style code run without one.
- Changing services' own code: a service class is plain TypeScript in both versions.
- A native (Rust) HTTP server. Bun already gives native speed to the same core.

## The design

### Two layers

1. **The core** holds an application as data:
   - controller records: a prefix, the dependencies, and the routes with their method, path, schemas, guards and status;
   - modules: their controllers, providers and imports;
   - the container's dependency graph.

   `createApp()` reads these records, wires every dependency once and registers the routes on the micro router. The core is plain TypeScript and runs under Node's type stripping.

2. **The decorators** only record data. `@controller`, `@GET` and the rest write to the class's decorator metadata, and `@controller` turns what its methods recorded into the same controller record the data style produces. Standard decorators, so the route decorator checks the handler against the route's schemas and guards.

What reads the data: `createApp()`, `expressots inspect` and `check`, ExpressoTS Studio, and an MCP server. They read it through `app.describe()`: the routes, modules, providers and who needs whom, as versioned JSON with names and never a provider's value (#1053).

### What an application writes

```ts
// app.ts
export const app = createApp([UserModule, BillingModule], {
  prefix: "/api",
  middleware: [cors()],
  authenticate: JwtAuthenticator,
  guards: [requireAuth()], // every route needs a caller unless it is public
});

// main.ts
await serve(app, { port: Number(process.env.PORT) || 3000 });

// tokens.ts: a typed token, so inject(API_KEY) is a string
export const API_KEY = token<string>("API_KEY");

// users/user.module.ts
export const UserModule = createModule([
  UserController,
  UserCreatedHandler,
  { provide: API_KEY, useValue: process.env.API_KEY },
]);

// users/user.controller.ts
@controller("/users")
export class UserController {
  private readonly findUser = inject(FindUserUseCase);
  private readonly createUser = inject(CreateUserUseCase);

  @GET("/:id", { params: UserParams })
  get({ params }: { params: UserParams }): User {
    const user = this.findUser.execute(params.id);
    if (!user)
      throw new AppError(`No user has id ${params.id}`, StatusCode.NotFound);
    return user;
  }

  @POST("/", {
    body: CreateUserRequestSchema,
    status: StatusCode.Created,
    guards: [requireAuth<Account>()],
  })
  create({
    body,
    principal,
  }: {
    body: CreateUserRequestDTO;
    principal: Principal<Account>;
  }): Promise<User> {
    return this.createUser.execute(body, principal.details.id);
  }
}

// users/create/create-user.usecase.ts
@provideSingleton()
export class CreateUserUseCase {
  private readonly users = inject(UserRepository);
  private readonly events = inject(EventEmitter);
  // ...
}

// users/user-created.handler.ts
@onEvent(UserCreated)
export class UserCreatedHandler implements EventHandler<UserCreated> {
  handle(event: UserCreated): void {
    // ...
  }
}
```

- **`createApp(modules, options)`** returns a value: the routes, the container and a fetch handler. Two applications in one process share nothing. Options: `prefix`, `middleware`, `environment`, `authenticate`, `guards`, `interceptors`.
- **`serve(app, options)`** runs the providers' `bootstrap()` hooks, then serves on Node. On Workers the application is the export. `app.handler(request)` answers a request in a test without a server.
- **`createModule([...])`**, as v4's `CreateModule`: it lists controllers, event handlers and value providers. As in v4, a class marked `@provide()` needs no module to list it: `inject()` finds it. `combineModules()` joins modules; `createApp()` also takes a list.
- **`@controller(prefix)`** and **`@GET/@POST/@PUT/@PATCH/@DELETE(path, options)`**. Route options: `body`, `params`, `query`, `headers`, `status`, `guards`, `interceptors`, `public`, `middleware`.
  - A schema is any [Standard Schema](https://standardschema.dev) library, such as zod or valibot. The libraries v4 validates with that are not Standard Schema (yup, class-validator) go through v4's validation registry.
- **A route method receives one object,** `{ body, params, query, headers, cookies, request, principal, env }`, and returns the response. `env` holds the runtime's bindings, a Worker's `env`, typed by `createApp<Env>()`:
  - a value as JSON;
  - a string as `text/plain`, so that one quoting the request cannot run as a page;
  - a `Response` as it is, with its own status;
  - `undefined` with no body.

  The route's `status` holds for all but a `Response`. Without one it is 200, or 204 for `undefined`.

  Without a `body` schema `body` is `unknown`. Without `params` or `query` schemas their values are strings. A handler type that disagrees fails with TS1241, followed by the two types, and the `AGENTS.md` the CLI writes says what that means.

- **`@provide()`, `@provideSingleton()`, `@provideTransient()`** and **`inject(Token)`** in a field or the constructor ([The container](#the-container)).
- **Errors:** `throw new AppError(message, StatusCode.NotFound)`, as in v4. Every error is a problem document with a code ([Errors](#errors)).

**Names.** v5 keeps v4's names wherever v4 has one, with v4's meaning; a v4 habit either works the same or fails to compile. It retires the names v4 took from NestJS letter for letter (`@UseGuards`, `@UseInterceptors`, `canActivate`, `ExecutionContext`, `CallHandler`). One rule for case: what you call is camelCase (functions and decorators, as `@controller`, `@provide`, `createModule`, `requireAuth()`); types are PascalCase with no `I` prefix (`Guard`, `EventHandler`, `Bootstrap`); acronyms as the platform writes them (`CreateUserRequestDTO`); files are kebab-case with a role suffix (`create-user.usecase.ts`). The one exception is forced: `delete` cannot name a function, so HTTP methods are spelled as HTTP spells them, `@GET` to `@DELETE`, as Next.js and SvelteKit route handlers are.

The rest of v4's application model carries over, with these changes:

| v4                                                                                                                              | v5                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@Guard`, `@UseGuards`, `@RequireRoles`, `@RequireAuthentication`                                                               | `guards` in the route's options: `requireAuth()`, `requireRoles()`, `combineGuards()`, `anyGuards()`. A guard is `{ name, check(context) }`, not `canActivate` |
| `@principal() principal: Principal`                                                                                             | `principal` in the handler's object, typed by the route's guards                                                                                               |
| `@Interceptor`, `@UseInterceptors`, `ExecutionContext`, `CallHandler`                                                           | `interceptors` in the options; `intercept(context, next)` with a plain `next()` and an `InterceptorContext`                                                    |
| `@provide(X) @OnEvent(E)` on a class with `handle(event)`, `EventEmitter`                                                       | `@onEvent(E)` on the class, `implements EventHandler<E>`, listed in a module; `inject(EventEmitter)`                                                           |
| `IBootstrap.bootstrap()`, `IShutdown.shutdown()`                                                                                | `Bootstrap` and `Shutdown`, the same methods; `bootstrap()` is where side effects go ([The container](#the-container))                                         |
| `this.Middleware.parse()`, `.addCors()`, `.applyPreset()` in `AppExpress`                                                       | `createApp(..., { middleware: [...] })`, middleware of the form `(request, ctx, next)`; bodies are parsed on demand                                            |
| `@provide`, `@provideSingleton`, `@provideTransient`, `CreateModule`                                                            | The same names and scopes, with no argument needed; `createModule([...])`. `provideInScope` has no v5 form yet                                                 |
| `@validatedBody(schema)`, `@body()`, `@param()`, `@query()`, `@headers()`, `@cookies()`, `@request()`, `@response()`, `@next()` | The route's options and the handler's object, with the same names. Parameter decorators do not exist in the standard                                           |
| `AppError(message, status)`, `StatusCode`                                                                                       | The same                                                                                                                                                       |
| Express middleware (`helmet`, `multer`, ...)                                                                                    | Not in core. On Node, for routes still behind the fallback below; on Workers it never ran                                                                      |

### The container

Our own container replaces the inversify fork in `packages/core/src/di` (5,947 lines). The sketch's container is about 100 lines and needs neither `reflect-metadata` nor legacy decorators. Four rules:

1. **A provider registers itself, as in v4.** `@provide()` binds a class, and `inject()` finds it with no module listing it. A module lists controllers, event handlers and values. A class nothing provides stops the start, naming the fix: _"UserController needs UserService, but nothing provides it. Mark UserService with @provide(), @provideSingleton() or @provideTransient()."_ (EXP1001, as in v4)
2. **v4's scopes, with v4's meaning.** `@provide()` is one instance per request, `@provideSingleton()` one per application, `@provideTransient()` one per injection. Templates and generators use `@provideSingleton()` for use cases and providers, which keep no per-request state, so a request costs no container work.
   - A controller lives once per application unless it injects something made per request; then it is made per request. `createApp()` finds out at start.
   - A controller made once per application is frozen, so a handler that keeps a caller's data on it throws instead of handing it to the next caller. A freeze is one level deep, so a field that holds a mutable array, plain object, `Map` or `Set` stops the start (EXP1010).
3. **Constructors and fields only wire. Side effects go in `bootstrap()`.** Connecting to a database or reading remote configuration happens in `bootstrap()` (v4's `IBootstrap`), which `serve()` runs before listening. So `createApp()` builds the whole graph with no I/O, and `check`, `inspect`, Studio and an MCP server can read it, and report a missing provider, without touching a database or opening a port.
4. **A singleton that injects a request-scoped provider stops the start:** _"AuditLog is created once per application but injects RequestContext, which is created per request. Make AuditLog request-scoped or pass the value as an argument."_ (EXP1003)
   - Request scope then costs only on the routes whose graph contains a request-scoped provider. That is known at start.
   - It works on Workers without `AsyncLocalStorage` or `nodejs_compat`.
   - NestJS instead makes the whole chain request-scoped without saying so.

Each failure is a `FrameworkError` with a code, a fix line and the dependency chain, raised by `createApp()` before anything starts. Besides EXP1001 and EXP1003: a cycle (EXP1004), `inject()` called outside the application (EXP1005) and a token provided twice (EXP1006). A provider whose `bootstrap()` fails leaves the application answering 503 (EXP4003) until a restart, without retrying. A value is provided under a typed token, `token<string>("API_KEY")`, never a string, so `inject()` returns its type. Every provider in the module tree is visible to every class in it: there are no `exports` lists.

### The HTTP layer

- **Our own core, `@expressots/micro`,** with a thin adapter per runtime: `node:http` on Node, and the runtime's own server on Bun, Deno and Workers.
- **The server sits behind a small interface.** A native server could be added later if Node ever falls behind; none is built.
- **The Node adapter uses lazy Fetch objects.**
  - It hands handlers a `Request` stand-in, and writes a returned value straight to the socket. A real `Request` or `Response` is built only when code touches more than the basics.
  - `instanceof Request` still holds. So that `new Request(request)` works, the adapter replaces `globalThis.Request` once with a subclass that accepts the stand-in, as Hono's Node server does; `Response` is not replaced. `serve(app, { lightweight: false })` builds a full `Request` for every request and touches no global.
  - One difference remains, as in Hono: Node's `fetch()` takes no stand-in as it is. In development the error says to pass `request.clone()`, or `new Request(url, request)`.
  - Merged in #1049, with a route index (a request tries only the routes whose literal path segments match), and released with 4.6.0, not in a 4.5.x patch (decided on 2026-12-14).
- **Express** is not in core. It stays in the compatibility package, and runs behind v5 through `serve(app, { fallback })` while an application migrates.
- **Fastify:** the planned adapter (#940, roadmap item F3) is dropped. The core reaches Fastify's speed without it, and an adapter would add 48 packages and a second request layer.

### Errors

**Every error is a problem document** (RFC 9457, `application/problem+json`) with an `EXP` code and a page on doc.expresso-ts.com. That includes a route that does not exist (`EXP2003`) and an uncaught error (`EXP2002`).

**Wiring mistakes stop the start,** each naming the class and the fix:

- a constructor that expects parameters;
- a dependency nothing provides (no `@provide()`, and no module lists it);
- an event handler made per request;
- `inject()` called outside a field or a constructor;
- a singleton injecting a request-scoped provider.

**A request that breaks a route's schema** is answered before the handler runs:

```json
{
  "type": "https://doc.expresso-ts.com/docs/errors/validation-failed",
  "title": "Validation Failed",
  "status": 400,
  "detail": "3 validation errors in the request body",
  "instance": "/api/users/1",
  "errorCode": "EXP3003",
  "errors": [
    {
      "in": "body",
      "field": "name",
      "message": "Too small: expected string to have >=2 characters",
      "code": "too_small"
    },
    {
      "in": "body",
      "field": "email",
      "message": "Invalid email address",
      "code": "invalid_format"
    },
    {
      "in": "body",
      "field": "role",
      "message": "Unrecognized key: \"role\"",
      "code": "unrecognized_keys"
    }
  ]
}
```

1. It is the shape a v4 application made by `expressots new` answers today (`setErrorHandler({ problemJson: true })`), so a client written against v4 keeps working.
2. `in` says which part of the request was wrong: `body`, `params`, `query` or `headers`. Clients that do not know it ignore it, as RFC 9457 requires.
3. `field` always names the location: nested as `items.0.quantity`, and an unknown key by its name. v4 4.5.1 answers an unknown key with `field: ""`; that is fixed in 4.5.x too.
4. `code` is the schema library's code when it gives one. A Standard Schema issue has only `message` and `path`, so the documentation tells clients to rely on `field` and `message`.
5. The submitted value is never echoed back, as in v4 today.
6. The status is 400, as in v4 and the common frameworks. RFC 9457's own example of a validation error uses 422 and `errors[].pointer`, but it calls that example fictional, and it would break v4 clients.

### Guards and the principal

A guard runs before the handler and either refuses the request or lets it through with a principal: the authenticated caller, as v4's `Principal` describes it (`details`, `isAuthenticated()`, `isInRole()`, `isResourceOwner()`).

**Guards are declared in the route's options.** The route decorator then knows the route is guarded, and types the principal:

```ts
@GET("/me", { guards: [requireAuth<Account>()] })
me({ principal }: { principal: Principal<Account> }) { ... }   // compiles

@GET("/oops")
oops({ principal }: { principal: Principal<Account> }) { ... } // does not compile: no guard on this route
```

Checked on 12 December. Of four routes (an authentication guard, a role guard, a public route and a route reading the principal with no guard), only the last failed to compile. So forgetting the guard on a route that reads the caller is a compile error, not a hole found in production.

- **The principal is in the handler's object from 4.6.0,** so v4 handlers using `@principal()` can move to the preview.
- **A guard decorator cannot change a method's type.** Guards given as decorators (`@UseGuards`, `@RequireRoles`, `@RequireAuthentication`) would leave the principal as `Principal | undefined`. They stay in the compatibility package, and `expressots upgrade` rewrites them into route options.
- **Controller-level guards have the same limit.** Guards on a whole controller protect every route, but its handlers see `Principal | undefined`. A handler that reads the principal carries the guard in its own route's options.

### Studio, inspect, check and MCP

All four read the application's data instead of reverse-engineering it:

- **Routes:** the route table, the same for v5 controllers and micro applications. Today the route scanner finds no routes in an application built on `@expressots/micro`, because it recognises only `@expressots/adapter-express`. Reading `app.routes()` fixes that in 4.5.x.
- **Dependencies:** the container's graph: providers, scopes, and who injects whom.
- **Request recording:** a Studio middleware of the form `(request, ctx, next)`, so it runs on every runtime micro runs on.
- **Tracing:** OpenTelemetry on Node, as today.

Studio support for v5 is part of 4.6.0. Live recording inside a Cloudflare Worker, where the Studio agent's Node server cannot run, is an open question.

## Coexistence and migration

A v4 application cannot switch in one step, and should not have to. Three mechanisms let it move a route or a module at a time.

**1. v5 decorators compile under either setting.** `experimentalDecorators` applies to a whole project, so legacy and standard decorators cannot be mixed in one project.

- v5's decorators work under both. Called as a legacy decorator, one receives `(target, key, descriptor)`; as a standard one, `(value, context)`. Its type is an overload of both, so TypeScript accepts it either way.
- Checked on 2026-12-05: the same decorator compiles and records its route under both settings. Under the standard, a handler typed without its schema fails with TS1241. Under the legacy setting it compiles, as legacy decorators always have.
- So a project keeps `experimentalDecorators`, mixes v4 and v5 controllers, and turns the setting off when its last parameter decorator is gone. That is when the compiler starts checking handlers.

**2. One process: v5 first, v4 behind it.** On Node, `serve(app, { fallback })` takes a Node request listener and passes it every request no v5 route matches. An Express application is such a listener. Routes move from v4 controllers to v5 ones without a proxy.

- **`AppExpress` has no public listener.** It builds its Express application inside `listen()`. Until it can return one, `main.ts` starts v4 on a free port, closes that port, and passes requests on with `(await v4.getHttpServer()).emit("request", req, res)`. That port is open while v4 starts.
- **Some paths are never handed over.** Express reads dot segments, a backslash, a raw `#` and two slashes at the end differently from v5, so they could reach the old copy of a route that has moved. v5 answers them with the 404.

**3. Shared services.** A service both halves use is created once and handed to v5 as a value: `{ provide: UserService, useValue: v4Container.get(UserService) }`.

**`expressots upgrade`** does the mechanical part and lists the rest.

**Rewritten:**

- `@inject` constructor parameters into `inject()` fields.
- `@Get`/`@Post`/... into `@GET`/`@POST`/..., and `@Http(n)` into `status`.
- `@validatedBody(S) body: T` into `{ body: S }` and `{ body }: { body: T }`.
- `@param("id") id: string` into a `params` schema of `z.string()`. The tool cannot know a parameter is a number, so it keeps strings and says so.
- `@RequireRoles("admin")` and the other guard decorators into `guards` in the route's options, and `@principal()` into `{ principal }`.
- `@provide(X)` and its siblings into `@provide()`, with no argument; `CreateModule` into `createModule`.
- `@OnEvent(E)` with `IEventHandler` into `@onEvent(E)` with `EventHandler`; `IBootstrap`/`IShutdown` into `Bootstrap`/`Shutdown`.

**Reported, not rewritten:**

- `@response()` and `@next()` handlers.
- Express middleware.
- Guards and interceptors that read Express's `req` or `res`.
- `AppExpress` hooks with custom code.
- **Every controller that keeps data in a field between calls.** v5 freezes a controller made once per application, so each is listed for review.

## Answers to #944

1. **TC39 standard decorators or legacy?**
   - The standard, as a layer over a data core. Decorators record data and nothing else.
   - They also run under the legacy setting during a migration.
   - Core depends on neither `reflect-metadata` nor emitted metadata. If the Stage 2.7 proposal changes, only that layer follows it.
2. **Can v4's `CreateModule()` and v5's `createModule()` both work for a while?** Yes. `CreateModule` and the v4 container move to the compatibility package in 5.0, and the fallback serves both in one process.
3. **What does the CLI generate during the transition?**
   - 4.6: v4 by default, and v5 with `expressots new --preview`. Generators follow the project's style.
   - 5.0: the default flips, and `--compat` keeps v4.
4. **Does decorator metadata survive esbuild, tsx and Bun?**
   - There is no emitted metadata to lose. Routes are recorded through the standard's `context.metadata`, which needs `Symbol.metadata`.
   - Neither Node 22 nor Bun 1.4 defines `Symbol.metadata`, so core sets it on import.
   - Checked under `tsc`, `tsx`, `ts-jest` and Bun.
5. **Cold start?** 106 ms from process start to first response, against 100 ms for the functional prototype and 273 ms for a v4 4.5.1 application. Median of 15 starts each, on one machine.

## Changes to the roadmap

- **D1 is decided:** a data core, with standard decorators as the one taught style. #944 is rescoped to this RFC.
- **F3, the Fastify adapter (#940), is dropped.**
- **The claim drops "first".** Several frameworks already ship agent tooling: Laravel Boost, Next.js, Encore, Hono 5 and `@nestjs/mcp`. The 5.0 launch says what the benchmark shows and nothing more. The candidate parts:
  - the structure of NestJS at the speed of Fastify;
  - no runtime dependencies;
  - a wrong program does not compile, and every error carries a code and a fix;
  - the fewest agent tokens against NestJS, Hono and Express.

  The last part is not true today ([Agents](#agents-v4-is-far-behind-and-the-prototype-is-not-yet-level)).

- **The 4.6.0 gate is unchanged:** on the benchmark, the preview matches 4.4 on pass rate and uses at least 15% fewer tokens. The cross-framework results decide what 5.0 claims, not whether 4.6.0 ships. The benchmark still needs tasks agents can fail.
- **5.0.0:** core keeps classes and standard decorators over the data core. The compatibility package holds:
  - legacy decorators, guard decorators and the Express parameter decorators;
  - the inversify container and `AppExpress`.

## What 4.6.0 has to build

1. In `@expressots/core/next`:
   - the data core;
   - the decorator layer, in both decorator modes;
   - the container and its four rules;
   - `createApp`.
2. Guards in route options with the typed principal. Interceptors and events on the v5 context.
3. `serve(app, { fallback })` in `@expressots/micro/node`, and `bootstrap()` before listening. **Done** (#1066).
4. The validation error above for v5 routes.
5. `expressots new --preview`, generators that follow the project, and an `AGENTS.md` for the v5 style that explains TS1241.
6. `inspect`, `check` and ExpressoTS Studio reading a v5 application's data.
7. `expressots upgrade` for the rewrites and reports above.
8. The benchmark: v5 starting projects and solutions for every task, tasks agents can fail, and the gate run.

Done before 4.6.0's own items:

- the lazy Fetch objects in micro's Node adapter (#1049) and `inspect` and Studio reading `@expressots/micro` applications (#1050), released with 4.6.0, not in a 4.5.x patch;
- the unknown-key `field` fix, released in 4.5.2 (#1046).

Item 1 was designed and approved on 2026-12-14 and merged the same day (#1052, #1053).

## Risks

- **The agent gap.**
  - The prototype is 26–36% behind Express, NestJS and Hono in tokens. A full v5 is larger than a 300-line prototype.
  - What should narrow the gap: fewer concepts per task, error messages that name the fix, and a short `AGENTS.md`.
  - Each change is measured on the benchmark before it is kept.
- **The decorator proposal may change.** That is contained in the decorator layer. Its larger emitted helpers are a cost for Workers bundles; compiling with shared helpers (`importHelpers`) is to be measured.
- **Two decorator modes are two code paths.** Each decorator is tested in both, and CI compiles a fixture project both ways.
- **TS1241 is a poor first line of error.** The `AGENTS.md` the CLI writes explains it, and the decorator types are to be shaped so the compiler's following lines name the mismatch.
- **Stand-in Fetch objects must behave like the real ones everywhere.** Each must turn into the real object whenever code reaches past what it covers. Passing the request on with `fetch(request)` is the first case to test.
- **The new default scope changes behaviour on migration.** `expressots upgrade` lists every provider that relied on request scope.
- **Guards and interceptors change their context.** Every guard written against Express's `req` needs editing; the upgrade tool can only report them.
- **The repeated handler type is a cost in every route.** A helper type that removes it is the first follow-up if agents or users find it heavy.

## Decisions

Decided by the maintainer on 2026-12-12:

| Question                            | Decision                                                                                                                                                                          |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The direction (D1)                  | A data core; standard decorators are the one taught style. The data style stays available for tools, generated code and tests                                                     |
| The entry point                     | `@expressots/core/next` until the full release                                                                                                                                    |
| ExpressoTS Studio                   | Supported in 4.6.0, reading the application's data                                                                                                                                |
| The HTTP layer                      | Our own fetch-native core. No Express, Fastify or native server in core; the Fastify adapter is dropped                                                                           |
| The container and the default scope | Our own container; one instance per application (superseded below); constructors wire and `bootstrap()` connects; a singleton injecting a request-scoped provider stops the start |
| The validation error                | v4's problem document with `errors[{ in, field, message, code? }]`, values never echoed                                                                                           |
| The principal                       | In the handler's object in 4.6.0; guards in route options; guard decorators in the compatibility package                                                                          |
| The claim                           | No "first"; the launch says what the benchmark shows                                                                                                                              |

Decided by the maintainer on 2026-12-14, with the design of item 1 (the data core, the container and `createApp`):

| Question                       | Decision                                                                                                                   |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| Tokens for values              | Typed tokens only, `token<string>("API_KEY")`; no string tokens                                                            |
| Provider visibility            | Flat: every provider in the module tree is visible to every class in it; no `exports` lists                                |
| `env` in the handler's object  | Yes, typed by `createApp<Env>()`                                                                                           |
| Starting without `serve()`     | The handler starts the application on its first request; a failed `bootstrap()` answers 503 until a restart, with no retry |
| Where the v5 core ships        | `@expressots/core/next`, with core depending on `@expressots/micro`                                                        |
| A returned string              | Sent as text, as micro sends it                                                                                            |
| The lazy Fetch objects (#1049) | Released with 4.6.0, not in a 4.5.x patch                                                                                  |

Decided by the maintainer on 2026-12-14, after running the preview template with Studio. The preview read as NestJS's API; v5 has its own names, v4's:

| Question             | Decision                                                                                                                                                                                  |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Names                | v4's names where v4 has one, with v4's meaning; NestJS's own names retired; one rule for case ([Names](#what-an-application-writes))                                                      |
| Registration         | v4's auto-binding: `@provide()` registers a class, and no module lists it. This replaces "every controller and provider is listed"                                                        |
| Default scope        | Replaces "one instance per application": `@provide()` is per request, as in v4; `@provideSingleton()` is once per application, which templates use for use cases and providers            |
| Controllers          | Once per application unless one injects something made per request; frozen when once per application, so a handler cannot keep a caller's data                                            |
| Parameter decorators | None (the standard has none): the handler's object carries v4's names, `headers` and `cookies` included                                                                                   |
| Guard method         | `check(context)`, returning a boolean, so an allowed request needs no promise; v4's `canActivate` is NestJS's name                                                                        |
| An anonymous caller  | `Authenticator.authenticate()` returns `undefined`; v4's `AuthProvider` returns an anonymous principal, which v5 would take for a caller, so the name differs                             |
| Worker bundle budget | Raised from 16 to 17 KiB gzip for the three-route v5 Worker as wrangler builds it (16.61 KiB with v4's names), plus 13 KiB minified (12.07 KiB; Hono 4.13 with the same routes: 9.00 KiB) |

Open:

- Live request recording in Studio inside a Cloudflare Worker.
- A helper type that removes the repeated handler type.
- The wording of the 5.0 claim, after the benchmark has tasks agents can fail and a second agent.

## Appendix: the same API in v4 and v5

The demo application (users with validation, an injected audit log) written both ways, run side by side on 2026-12-05. Every valid request got the same answer.

|                  | v4 today                                                               | v5                                                                           |
| ---------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Starting the app | `class App extends AppExpress { ... }` and `bootstrap(App)` (19 lines) | `createApp(AppModule, { prefix })` and `serve(app)` (4 lines)                |
| Dependencies     | `constructor(@inject(UserService) private users: UserService)`         | `private readonly users = inject(UserService);`                              |
| A validated body | `create(@validatedBody(CreateUser) body: CreateUser)`                  | `@POST("/", { body: CreateUser })`, `create({ body }: { body: CreateUser })` |
| A path parameter | `@param("id") id: string`, then `Number(id)`                           | `{ params: UserParams }`, then `params.id` is a number                       |
| A guarded route  | `@RequireAuthentication()` and `@principal() principal: Principal`     | `{ guards: [requireAuth()] }` and `{ principal }`, typed                     |
| `GET /users/abc` | 404, after the handler ran with `NaN`                                  | 400, before the handler runs                                                 |
| `tsconfig.json`  | `experimentalDecorators`, `emitDecoratorMetadata`                      | neither                                                                      |

Services' own code did not change.
