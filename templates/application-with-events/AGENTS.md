# Agent instructions

ExpressoTS v4 application (opinionated layout) with the type-safe Event Bus wired in.

## Entry points

- `src/main.ts`: `import "./env"` first, which calls `loadEnvSync()`, then
  `bootstrap(App)` from `@expressots/core`. Keep that import on top.
- `src/app.ts`: `class App extends AppExpress` (from `@expressots/adapter-express`).
  Registers modules via `CreateModule([...])` from `@expressots/core` and calls
  `setupEventSystemForExpress(this.container.Container)` in `configureServices`.
  Lifecycle hooks: `globalConfiguration`, `configureServices`,
  `postServerInitialization`, `serverShutdown`. Providers' `bootstrap()` runs
  before the port opens, `postServerInitialization` after.
- Controllers: `@controller`, `@Get`, `@Post`, etc. from `@expressots/adapter-express`.
- Injectable classes: `@provide()` from `@expressots/core`.
- Events: sample `src/events/user-created.event.ts` + `welcome-email.handler.ts`.
  Handlers must be registered in a module for discovery.
- `expressots.config.ts`: CLI config, typed by `@expressots/shared`.

## Commands

- `npm run dev`: dev server with reload.
- `npm run build` / `npm run prod`: compile to `dist/` and run it with `NODE_ENV=production`.
- `npm test`, `npm run lint`, `npm run format`.
- `npx expressots check`: starts the app up to the point of listening and
  exits, status 0 or 1, without opening a port. Run it after changing
  providers, `@inject` or modules. `--json` prints the result as one object.
- `npx expressots inspect --json`: routes, providers, middleware, modules and
  who depends on whom, read from source.
- `EXPRESSOTS_LOG=json npm run dev`: one JSON object per log line, as in
  production. `EXPRESSOTS_LOG=text` gives text there.
- `npx expressots g <schematic> <name>`: generate code
  (service, controller, usecase, dto, module, provider, entity,
  middleware, interceptor, event, handler, guard, config).

## Layout

- Opinionated structure: controllers and usecases live under `src/useCases/<feature>/`
  when generated with `expressots g service`; shared code under `src/providers/`,
  `src/entities/`, `src/middleware/`, `src/interceptors/`, `src/events/`,
  `src/guards/`, `src/config/`.
- Path aliases (`@useCases/*`, `@providers/*`, `@events/*`, etc.) are declared in
  `tsconfig.json` and mirrored in `jest.config.ts`.
- New controllers/handlers must be registered in a module passed to
  `configContainer` in `src/app.ts` (or generated modules).
- Tests in `test/`, using `createTestApp` + `setupExpressoTSMatchers`
  from `@expressots/core/testing`.
- Request bodies are validated with a zod schema named in the decorator:
  `@validatedBody(EchoSchema)` in `src/app.controller.ts` is the pattern.
  `npx expressots g service <name>` writes the same for a new endpoint.
- Errors are answered as `application/problem+json`
  (`setErrorHandler({ problemJson: true })` in `src/app.ts`). Throw
  `new AppError(message, status)` for a failure you expect.
- A guard's 403 says `Access denied`. The log says which role or permission
  was missing.

## Errors and warnings

A framework error or development warning ends with a `Code: EXPnnnn` line, with
a `Fix:` line above it.

| Code    | What happened                                                          | Fix                                                                      |
| ------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| EXP1001 | A class asked the container for a dependency nothing provides          | Put `@provide(X)` on the class, or bind it in a module                   |
| EXP1002 | No `@inject(X)`: none or another's argument; class or base undecorated | Add `@inject(X)` or `@injectable()`, as the `Fix:` line says             |
| EXP1013 | Two or more bindings match one dependency                              | Remove one, or name each and ask with `@named("<name>")`                 |
| EXP1014 | `createTestApp()` found no container in the application                | Put `configContainer([...])` in a field of the class                     |
| EXP2001 | `@body()` is `undefined` although the request carried a body           | Call `this.Middleware.parse()` in `configureServices()`                  |
| EXP2002 | A handler threw an error that nothing caught                           | Fix the error named in the response's `detail`                           |
| EXP2003 | No route matches the request's method and path                         | Check the path, the method and the global prefix                         |
| EXP2004 | The request's `Content-Type` is not one the route accepts              | Send a type named in the response's `detail`                             |
| EXP3001 | A value is not checked: `@validatedBody()` or `@body()` has no schema  | Use `@validatedBody(Dto)`                                                |
| EXP3002 | class-validator or class-transformer is missing: no start              | Install both packages                                                    |
| EXP3003 | A value in the request broke a rule of its schema                      | Read `errors` in the response                                            |
| EXP3004 | No registered adapter can apply the schema in `@validatedBody(schema)` | Use a class-validator class, a zod or yup schema, or register an adapter |
| EXP4001 | Another process is listening on the application's port                 | Stop it, or change `PORT` in `.env`, or in the shell if no `.env` has it |
| EXP4002 | A `@controller` class is in no module; in v5 a warning from `check`    | Add it to a module given to `configContainer()`, or `createApp()` in v5  |
| EXP4004 | A route declares a guard and authorization is not set up               | Call `setupAuthorizationForExpress()` in `configureServices()`           |
| EXP4005 | CORS allows credentials for any origin                                 | List the allowed origins in `cors.origin`                                |
| EXP4006 | A value that cannot be used, e.g. in `setTrustProxy()` (proxies)       | Do what the message's `Fix:` says                                        |
| EXP4008 | A required environment variable or its `.env` file is missing          | Set the variables it names, in the file or the platform, as `Fix:` says  |
| EXP4009 | Two decorators register one class, e.g. `@provide` and `@controller`   | Remove the one it names: `@controller()` alone is enough                 |
| EXP4010 | Only in 4.x: `security` overrides replaced those of `applyPreset()`    | Update to 5.0, which merges the two                                      |
| EXP4011 | `helmet`, `cors` or `express-rate-limit` is asked for, not installed   | Install it, or write `headers`, `cors` or `rateLimit: false` if meant    |
| EXP4012 | `csrf` in `security()` does nothing                                    | Add a CSRF package, or `SameSite` cookies and an `Origin` check          |
| EXP4013 | A class has a custom scope, which is refused wherever it is bound      | Use `@provideSingleton()` and pass the user's or tenant's id in calls    |
| EXP4014 | The path in `this.Middleware.add({ path, middlewares })` has no route  | Write a route's path as `Fix:` shows, without the global prefix          |
| EXP4015 | `createTestApp()` cannot carry out a mock, a hook or an option         | Do what `Fix:` says, e.g. give the mock a `useValue()`                   |
| EXP4017 | A route names an interceptor that cannot run                           | Follow `Fix:`: give a class or an object with `intercept()`              |
| EXP4018 | The adapter is below 5, beside `@expressots/compat` 5                  | Set the adapter and `@expressots/shared` to `^5.0.0`, and install        |
| EXP4019 | A class extends `GuardCache` and overrides a method                    | Implement `IGuardCache`; do not extend `GuardCache`                      |
| EXP4021 | No `cors.origin`, or its variable is not set: other websites refused   | `cors: { origin: ["https://app.example.com"] }` in `security`            |
| EXP4023 | `session()` has no secret, or an empty one in its list                 | Set its variable; to change it, `secret: [newSecret, oldSecret]`         |

Three mistakes to avoid:

- Write `@inject(Dep)` on every constructor parameter. `npm run dev` runs
  through tsx, which emits no decorator metadata, so a parameter typed only by
  its class fails there (EXP1002) and works after `npm run build`.
- For a validated body write `@validatedBody(Schema)` with a zod schema, not
  `@body() dto: SomeInterface`: an interface does not exist at runtime, so
  nothing is checked against it.
- Call `this.Middleware.parse()` in `configureServices`; without it `@body()`
  is `undefined` (EXP2001).

## Do not use v3 APIs

These were removed in v4. Never write or suggest:

- `AppFactory` (use `bootstrap(App)`).
- `BaseController` (controllers are plain classes with `@controller`).
- `IMiddleware` (use `this.Middleware` helpers or Express middleware directly).
- `ExpressoConfig` imported from `@expressots/core`
  (config types come from `@expressots/shared`).
