# Agent instructions

ExpressoTS v4 micro API: single-file, functional style. No DI container by default.

## Entry points

- `src/api.ts` is the whole app: `micro()` from `@expressots/adapter-express`
  creates the app and exports it; routes are `app.get("/path", handler)`.
  It listens only when the file is started, not when a test imports `app`.
- Validate a body by putting `validateBody(schema)` in front of the handler:
  `app.post("/users", validateBody(CreateUser), (req) => ...)`. The schema is
  a zod schema (zod is installed), a yup schema or a class-validator class.
  Never read `req.body` in a POST, PUT or PATCH route without it.
- Errors: `app.setErrorHandler({ problemJson: true })` is already called, so
  every failure is an RFC 9457 problem document. Throw
  `AppError.notFound("User", id)` and its siblings from `@expressots/core`
  for a failure you expect; do not write `res.status(4xx).json(...)` by hand.
- Keep the single-file style. Add routes to `src/api.ts`; do not create
  controllers, modules, or usecases here.
- Need DI, `@provide` classes, `CreateModule`, or `AppExpress`? That is the
  `application` template; see `examples/full-di-api.example.ts` for the
  graduation path (or `createMicroAPI()` for a middle ground).
- `expressots.config.ts`: CLI config, typed by `@expressots/shared`.
- `examples/`: runnable extras (circuit breaker, service discovery,
  service client, serverless lambda). Run with `npm run example:<name>`.

## Commands

- `npm run dev`: dev server with reload.
- `npm run build` / `npm run prod`: compile to `dist/` and run it with `NODE_ENV=production`.
- `npm test`, `npm run lint`, `npm run format`.
- `npx expressots check`: loads `src/api.ts`, registers its routes and exits,
  status 0 or 1, without opening a port. `--json` prints the result as one
  object.
- `EXPRESSOTS_LOG=json npm run dev`: one JSON object per log line.

## Error codes

A framework error or development warning ends with a `Code: EXPnnnn` line, and
an error response carries the code as `errorCode`.

| Code    | What happened                                               | What to change                                                |
| ------- | ----------------------------------------------------------- | ------------------------------------------------------------- |
| EXP2002 | A route threw an error that nothing caught                  | Fix the error named in the response's `detail`                |
| EXP2003 | No route matches the request's method and path              | Check the path and the method                                 |
| EXP3003 | The body broke a rule of the schema given to `validateBody` | Read `errors` in the response                                 |
| EXP3004 | Nothing can apply the schema given to `validateBody`        | Give it a zod schema, a yup schema or a class-validator class |
| EXP4001 | Another process is listening on the application's port      | Stop it, or start on another port with `PORT=<n>`             |

## Config

- Env vars only: `PORT`, `NODE_ENV` (see `.env.example`). `src/api.ts` loads
  `.env` at its top, only when started; read `process.env` below that line. A
  value in `.env` wins over the shell's, except `NODE_ENV`.
- Tests in `test/` import `app` from `src/api.ts`, listen on port 0 and send
  requests with `request(baseUrl)` from `@expressots/core/testing`.

## Do not use v3 APIs

These were removed in v4. Never write or suggest:

- `AppFactory` (v4 uses `micro()` here, or `bootstrap(App)` in full apps).
- `BaseController` (no controllers in this template at all).
- `IMiddleware` (use `app.use` with Express middleware).
- `ExpressoConfig` imported from `@expressots/core`
  (config types come from `@expressots/shared`).
