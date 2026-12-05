# RFC: The v5 API, decorator-first on standard decorators

- **Status:** Draft for the maintainer's review
- **Date:** 2026-12-05
- **Decision it implements:** D1 in the [roadmap](https://github.com/expressots/expressots/wiki/Roadmap#decisions), decided 2026-12-05: v5 is decorator-first, on standard (TC39) decorators
- **Rescopes:** #944 (decorator-based module and container declaration), whose five questions are answered [below](#answers-to-944)
- **Evidence:** [expressots/benchmark#2](https://github.com/expressots/benchmark/pull/2): three prototypes, their speed, the compiler's behaviour, and 96 agent runs

## Summary

ExpressoTS v5 keeps the shape ExpressoTS applications have today: controllers, injectable services and modules, declared with decorators. What changes is the kind of decorator and what a route declares:

- **Standard decorators, not `experimentalDecorators`.** No `reflect-metadata`, no emitted type metadata, nothing a toolchain can drop.
- **A route declares its schemas, and the compiler holds the handler to them.** A handler receives one object, `{ body, params, query, request }`. If its type disagrees with the route's schemas, or names a value the route has no schema for, the program does not compile.
- **Dependencies are asked for in fields:** `private readonly users = inject(UserService);`.
- **It runs on the fetch-native runtime** that shipped in 4.5.0 (`@expressots/micro`): on Node and Cloudflare Workers, where that runtime is tested, and on any runtime with the Fetch API.

The 4.6.0 preview ships this API next to v4, opt-in. A v4 application moves to it in steps, inside one project and one process, without a day on which everything changes at once ([Coexistence and migration](#coexistence-and-migration)).

## What the decision rests on

Three prototypes of the v5 API were built on `@expressots/micro`, each the smallest API that can build the benchmark's tasks: decorators on legacy `experimentalDecorators`, decorators on the standard, and a functional style. They were measured against each other and against ExpressoTS 4.5.0 ([benchmark#2](https://github.com/expressots/benchmark/pull/2), [`agent/prototypes/`](https://github.com/expressots/benchmark/tree/main/agent/prototypes)).

|                                                           | Legacy decorators               | Standard decorators | Functional       |
| --------------------------------------------------------- | ------------------------------- | ------------------- | ---------------- |
| Requests a second, next to bare `@expressots/micro`       | 97–100%                         | 100–101%            | 99–101%          |
| Start to first response (v4 4.5.1: 273 ms)                | 107 ms                          | 106 ms              | 100 ms           |
| A body typed without a schema, or against a different one | compiles                        | does not compile    | does not compile |
| A path parameter typed as a number with no schema         | compiles; the value is a string | does not compile    | does not compile |
| Agent tokens next to 4.5.0, Claude Code / Codex           | −42% / −63%                     | −51% / −60%         | −39% / −62%      |
| Agent runs passed                                         | 24 of 24                        | 24 of 24            | 24 of 24         |

- **Speed does not separate them.** Each does its wiring once at start, so a request costs the same. All three start about 2.6 times faster than a v4 application, because none loads Express, inversify or `reflect-metadata`.
- **Agents do not separate them either.** Every v5 style roughly halved the work against 4.5.0, partly because a prototype is far smaller than v4, and the two agents ranked the three styles differently.
- **Safety separates the legacy style from the other two.** A legacy parameter decorator's type is an annotation nobody checks. A standard method decorator is checked against the method it decorates, so the route decorator can require the handler to accept what the schemas produce.

Decorator-first on the standard therefore matches the functional style where it was measured, and keeps the direction ExpressoTS applications already follow. That is decision D1.

Toolchains, checked on the standard-decorator prototype: `tsc`, `tsx` (esbuild), `ts-jest` and Bun 1.4.5 run it. Node's own TypeScript support does not: it removes types and does not transform decorators, so a v5 application, like a v4 one today, runs through a compiler or a loader.

## Goals

- A wrong program does not compile, and a failing one says how to fix it: the [claim](https://github.com/expressots/expressots/wiki/Roadmap#the-claim) 5.0 has to earn.
- The shape of an ExpressoTS application stays: an existing user recognises a v5 application.
- Standard TypeScript only (principle 3): no `experimentalDecorators`, no `reflect-metadata`.
- One runtime under every target: the 4.5.0 runtime.
- A migration in steps, with a tool for the mechanical part.

## Non-goals

- A functional API in core. `@expressots/micro` stays for a handler without classes.
- Running without a compiler under Node's type stripping (see above).
- Changing services' own code: a service class is plain TypeScript in both versions.

## The API

What an application writes, the same API as the [side-by-side demo](#appendix-the-same-api-in-v4-and-v5):

```ts
// app.ts
export const app = createApp(AppModule, {
  prefix: "/api",
  middleware: [cors()],
});

// main.ts
await serve(app, { port: Number(process.env.PORT) || 3000 });

// app.module.ts
@Module({
  controllers: [UserController, AuditController],
  providers: [
    UserService,
    AuditLog,
    { provide: "API_KEY", useValue: process.env.API_KEY },
  ],
  imports: [BillingModule],
})
export class AppModule {}

// users/user.controller.ts
@Controller("/users")
export class UserController {
  private readonly users = inject(UserService);

  @Get("/:id", { params: UserParams })
  get({ params }: { params: UserParams }): User {
    const user = this.users.find(params.id);
    if (!user) throw new HttpError(404, `No user has id ${params.id}`);
    return user;
  }

  @Post("/", { body: CreateUser, status: 201 })
  create({ body }: { body: CreateUser }): User {
    return this.users.create(body);
  }
}

// users/user.service.ts
@Injectable()
export class UserService {
  private readonly audit = inject(AuditLog);
  // ...
}
```

The parts:

- **`createApp(RootModule, options)`** returns a value: the routes of the controllers its modules list, a container, and a fetch handler. Two applications in one process share nothing (principle 2). Options: `prefix`, `middleware`, `environment`.
- **`serve(app, options)`** serves it on Node; on Workers the application is the export; `app.handler(request)` answers a request in a test without a server.
- **`@Module({ controllers, providers, imports })`**: every controller and provider an application uses is listed, as 4.4 already requires for controllers (`EXP4002`). A service no longer registers itself by being imported.
- **`@Controller(prefix)`** and **`@Get/@Post/@Put/@Patch/@Delete(path, options)`**. Route options: `body`, `params`, `query`, `status`, `middleware`. A schema is any [Standard Schema](https://standardschema.dev) library, such as zod or valibot, directly; the other libraries v4 validates with (yup, class-validator) are proposed to go through v4's validation registry.
- **A route method receives one object**, `{ body, params, query, request }`, and returns the response: a value as JSON with the route's status, a `Response` as it is, `undefined` as 204. Without a `body` schema `body` is `unknown`; without `params` or `query` schemas their values are strings. A handler type that disagrees fails with TS1241 ("Unable to resolve signature of method decorator"), followed by the two types; the `AGENTS.md` the CLI writes says what that means.
- **`@Injectable(options?)`** and **`inject(Token)`** in a field or the constructor. Values: `{ provide, useValue }`, then `inject<string>("API_KEY")`. The default scope is one instance per application. v4's default is one per request, which loses state an author expects to keep; the benchmark's audit-log task is built on that trap.
- **Errors:** `throw new HttpError(status, message)`. Every error is a problem document with a code.
- **Wiring mistakes stop the start**, naming the class and the fix: a constructor that expects parameters, a dependency no module provides, a provider without `@Injectable()`, a controller without `@Controller()`.

The rest of v4's application model carries over, with these changes:

| v4                                                                                                                | v5                                                                                                                                                                            |
| ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@Guard`, `@UseGuards`, `@RequireRoles` and the other guard decorators                                            | Kept: class and method decorators work under the standard. A guard receives a v5 context (the Fetch `Request`, the route, the principal) instead of Express's `req` and `res` |
| `@Interceptor`, `@UseInterceptors`                                                                                | Kept, with the same change of context                                                                                                                                         |
| `@OnEvent`, `EventEmitter`                                                                                        | Kept; the emitter is injected with `inject(EventEmitter)`                                                                                                                     |
| `onBootstrap` / `onShutdown` on providers                                                                         | Kept: they are interfaces, not decorators                                                                                                                                     |
| `this.Middleware.parse()`, `.addCors()`, `.applyPreset()` in `AppExpress`                                         | `createApp(..., { middleware: [...] })`, with middleware of the form `(request, ctx, next)`; bodies are parsed on demand, so `parse()` has no equivalent                      |
| `@provideTransient`, `provideInScope`                                                                             | `@Injectable({ scope: "transient" \| "request" })`                                                                                                                            |
| `@validatedBody(schema)`, `@body()`, `@param()`, `@query()`, `@headers()`, `@request()`, `@response()`, `@next()` | The route's options and the handler's object. Parameter decorators do not exist in the standard                                                                               |
| `AppError(message, status)`                                                                                       | `HttpError(status, message)`                                                                                                                                                  |
| Express middleware (`helmet`, `multer`, ...)                                                                      | Not in core. On Node, through the fallback below; on Workers it never ran                                                                                                     |

## Coexistence and migration

A v4 application cannot switch in one step, and should not have to. Three mechanisms let it move a route or a module at a time.

**1. v5 decorators compile under either setting.** `experimentalDecorators` applies to a whole project, so legacy and standard decorators cannot be mixed in one project. v5's decorators work under both: a decorator called as a legacy decorator receives `(target, key, descriptor)`, as a standard one `(value, context)`, and its type is an overload of both, so TypeScript accepts it either way. Checked on 2026-12-05: the same decorator compiles and records its route under both settings; under the standard a handler typed without its schema fails with TS1241, under the legacy setting it compiles, as legacy decorators always have. So a project keeps `experimentalDecorators`, mixes v4 and v5 controllers, and turns the setting off when its last parameter decorator is gone. That is when the compiler starts checking handlers.

**2. One process: v5 first, v4 behind it.** On Node, `serve(app, { fallback })` takes a Node request listener and passes it every request no v5 route matches. A v4 `AppExpress` application is such a listener. Routes move from v4 controllers to v5 ones without a second port or a proxy. Not yet built: `serve()` has no `fallback` today.

**3. Shared services.** A service the two halves both use is created once and handed to v5 as a value: `{ provide: UserService, useValue: v4Container.get(UserService) }`.

**`expressots upgrade`** does the mechanical part and lists the rest:

- **Rewritten:** `@inject` constructor parameters into `inject()` fields; `@controller` into `@Controller`; `@Http(n)` into `status`; `@validatedBody(S) body: T` into `{ body: S }` and `{ body }: { body: T }`; `@param("id") id: string` into a `params` schema of `z.string()` (the tool cannot know a parameter is a number, so it keeps strings and says so); `AppError(m, s)` into `HttpError(s, m)`, swapping the arguments; `@provideSingleton(X)` into `@Injectable()` plus an entry in the module's `providers`.
- **Reported, not rewritten:** `@response()` and `@next()` handlers, Express middleware, guards and interceptors that read Express's `req` or `res`, and `AppExpress` hooks with custom code.

## The validation error

An application made by `expressots new` answers an invalid body with a problem document carrying `errorCode: "EXP3003"` and a top-level `errors[]` of `{ field, message, code }`: its templates call `setErrorHandler({ problemJson: true })`. Without that call the controller path answers the bare `"type": "validation-error"` body with the same `errors[]`. `@expressots/micro` does not validate, and the prototypes answered a third shape, with `details.errors[].path`. Proposed: v5 answers the shape the templates already produce, so a client written against a v4 application keeps working.

## Answers to #944

1. **TC39 standard decorators or legacy?** The standard, with decorators that also run under the legacy setting during a migration. Core depends on neither `reflect-metadata` nor emitted metadata.
2. **Can `@Module()` and `CreateModule()` both work for a while?** Yes: `CreateModule` and the v4 container move to the compatibility package in 5.0, and the fallback serves both in one process.
3. **What does the CLI generate during the transition?** v4 by default in 4.6; v5 with `expressots new --preview`, and generators follow the project's style. In 5.0 the default flips and `--compat` keeps v4.
4. **Does decorator metadata survive esbuild, tsx and Bun?** There is no emitted metadata to lose. Routes are recorded through the standard's `context.metadata`, which needs `Symbol.metadata`. Neither Node 22 nor Bun 1.4 defines it, so core sets it on import, as the prototype does. Checked under `tsc`, `tsx`, `ts-jest` and Bun.
5. **Cold start?** 106 ms from process start to first response, against 100 ms for the functional prototype and 273 ms for a v4 4.5.1 application, median of 15 starts each on one machine.

## Changes to the roadmap

- **D1** becomes decided: decorator-first, on standard decorators. #944 is rescoped to this RFC.
- **4.6.0's example and bullets** describe this API instead of route values. The gate is unchanged: on the benchmark, the preview matches 4.4 on pass rate and uses at least 15% fewer tokens. The benchmark still needs tasks agents can fail first.
- **Principle 1, one declaration per fact:** the schema is the declaration. The handler's annotation repeats its type, but the compiler holds the two together, so they cannot drift. A helper type that removes the repetition is an open question.
- **Principle 3, standard TypeScript only:** holds. The claim "runs under Node's own type stripping" is withdrawn.
- **5.0.0:** core keeps classes and standard decorators. The compatibility package holds legacy decorators, the inversify container, `AppExpress` and the Express parameter decorators. The bridge becomes the fallback in [Coexistence](#coexistence-and-migration).

## What 4.6.0 has to build

1. The decorators, the container and `createApp` in `@expressots/core`, under an opt-in entry point, from the prototype, with the dual-mode decorators.
2. Guards, interceptors and events on the v5 context.
3. `serve(app, { fallback })` in `@expressots/micro/node`.
4. The validation error above for v5 routes.
5. `expressots new --preview`, generators that follow the project, and `AGENTS.md` for the v5 style.
6. `inspect` and `check` reading a v5 application from its module graph, and ExpressoTS Studio fed from the same data. Until then Studio shows v4 applications only.
7. `expressots upgrade` for the mechanical rewrites.
8. The benchmark: v5 starting projects and solutions for every task, and the gate run.

## Risks

- **Two decorator modes are two code paths.** Each decorator needs tests in both modes; CI compiles a fixture project both ways.
- **Guards and interceptors change their context.** Every guard written against Express's `req` needs editing; the upgrade tool can only report them.
- **The repeated handler type is a cost in every route.** If agents or users find it heavy, a helper type is the first follow-up.
- **The prototype is not the framework.** The agent results measured 160–300 lines of API; a full v5 is larger, so the gate has to be passed by the real preview.

## Decisions requested

1. Approve the direction: the API above, on the 4.5.0 runtime, as 4.6.0's preview.
2. The entry point: `@expressots/core/next` (the roadmap's working name) or a separate package.
3. The validation error shape above.
4. The default scope: one instance per application.
5. Whether a route's input carries the guard's principal (`{ principal }`) in 4.6, or later.
6. Whether Studio support for v5 is part of 4.6.0 or follows it.

## Appendix: the same API in v4 and v5

The demo application (users with validation, an injected audit log) written both ways, run side by side on 2026-12-05. Every valid request got the same answer.

|                  | v4 today                                                               | v5                                                                           |
| ---------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Starting the app | `class App extends AppExpress { ... }` and `bootstrap(App)` (19 lines) | `createApp(AppModule, { prefix })` and `serve(app)` (4 lines)                |
| Dependencies     | `constructor(@inject(UserService) private users: UserService)`         | `private readonly users = inject(UserService);`                              |
| A validated body | `create(@validatedBody(CreateUser) body: CreateUser)`                  | `@Post("/", { body: CreateUser })`, `create({ body }: { body: CreateUser })` |
| A path parameter | `@param("id") id: string`, then `Number(id)`                           | `{ params: UserParams }`, then `params.id` is a number                       |
| `GET /users/abc` | 404, after the handler ran with `NaN`                                  | 400, before the handler runs                                                 |
| `tsconfig.json`  | `experimentalDecorators`, `emitDecoratorMetadata`                      | neither                                                                      |

Services' own code did not change.
