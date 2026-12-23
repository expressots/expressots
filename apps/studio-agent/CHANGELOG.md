# @expressots/studio-agent

## 4.6.0

### Minor Changes

- v5 preview, expressots upgrade and six security fixes for v4
- b7d3d07: ExpressoTS Studio draws its map of a v5 application from the application's own data. `serve()` from `@expressots/micro/node` hands an application's `describe()` to the Studio agent when it has one, as an application from `createApp()` in `@expressots/core/next` does. The agent's new `appDescription` option then gives Studio the routes with their controller, handler, guards and interceptors, and the architecture map: controllers, providers, modules, who needs whom, and the guards and interceptors as nodes. For a v5 application this is exact where reading the source would have to guess.

### Patch Changes

- 56b4d8a: Runtime dependencies move to their current releases: `qs` 6.17.2 in the Express adapter, and OpenTelemetry SDK 3.2 (`sdk-node` 0.303, `auto-instrumentations-node` 0.85) in the Studio agent.
- 5eb013c: ExpressoTS Studio and `expressots inspect` see `@expressots/micro` applications. Until now they read only applications built with adapter-express: a micro app showed no routes and recorded nothing.

  `expressots inspect` and Studio's map read the routes and middleware of a `micro()` imported from `@expressots/micro`, as they do for adapter-express's. With `@expressots/studio-agent` installed, `serve()` from `@expressots/micro/node` starts the Studio agent in development, as adapter-express does: Studio lists the routes from `app.routes()`, and records each request and response with secrets redacted. `serve(app, { studio: true })` starts it in any environment; `{ studio: false }` or `EXPRESSOTS_STUDIO=false` turns it off. An agent that is installed but fails to load is reported, not passed over in silence.

  The agent records through `agent.wrapFetch(handler)`, which sees only the `Request` and the `Response`, so it works on any server. A response micro builds from a plain value is read without becoming a Fetch `Response`, and a stream such as server-sent events is never held up. Routes from a fetch-native app are given with the new `appRoutes` option.

## 4.5.2

### Patch Changes

- ExpressoTS 4.5.2 fixes two things: console.error(err) in an application class prints the error and its stack again instead of {} (most visible in production with Express 5.3.0), and a validation error now names a key the schema doesn't allow in its field.

## 4.5.1

### Patch Changes

- `@expressots/micro` on AWS Lambda without `NODE_ENV` now answers errors as production, with no error messages or nearby routes leaked, matching core; and `cloudflareBindings<Env>()` in adapter-express accepts optional bindings under `strictNullChecks`.

## 4.5.0

### Minor Changes

- 4.5.0: a new fetch-native runtime, `@expressots/micro`, with typed Cloudflare bindings and a Node adapter. New Cloudflare Workers are built on it at 6 KiB, against about 202 KiB, with no `nodejs_compat`. Workers and Lambda with no `NODE_ENV` no longer send error details to clients. Existing applications are otherwise unchanged.

## 4.4.1

### Patch Changes

- 2fa89e2: `expressots inspect` reports the module and the middleware of an application as `expressots new` makes it.

  For every new application, and for every template and example, it said "0 middleware, 0 modules". The scan counted a module only when it was given a name (`export const UserModule = CreateModule([...])`) and a middleware only when it was a class of the project. A new application has neither: its module is written where it is given to the container, `configContainer([CreateModule([AppController])])`, and its middleware is set up by calls such as `this.Middleware.applyPreset("api")`.

  Both are reported now:

  - **Modules with no name** are listed as `(inline)`, with the file and line of the `CreateModule(` call and the classes they list. A named module in their list stands for its members.
  - **Middleware set up through the middleware service** is listed by what the call sets up (`preset api`, `parse`, `security`, `errorHandler`, the name of what is given to `add()`, the name given to `register()`), with the call as written, its file and line, and the scope `global` or `registered`. A preset is reported by its name: the report says what the source declares, not what the framework registers for it.
  - A middleware class handed to `Middleware.add()` is reported with the scope `global`.

  In the JSON report these are new entries in `middleware` and `modules`, with new optional members: `call` and `line` on a middleware, `line` and `inline` on a module. Named modules gain `line`. `schemaVersion` stays 1: nothing was renamed or removed. A commented-out call or an example in a doc comment is not reported.

  The Architecture Map of Studio draws what it drew: a box for each named module and a node for each middleware class. One detail of it can change: a class handed to `Middleware.add()` is marked as global from the scan, where it used to wait for the running application to say so.

- e02364c: `expressots inspect` reads the routes of an application built with `micro()` or `createMicroAPI()`.

  It printed six zeroes for such a project: the scan read decorators, and these applications register their routes and middleware by calling functions. The calls are read now. For the `micro` template:

  ```text
  0 controllers, 3 routes, 0 services, 0 providers, 1 middleware, 0 modules. Read from ./src; nothing was run.

  Routes
    GET   /        app -> (inline)
    POST  /echo    app -> (inline)  (body EchoSchema)
    GET   /health  app -> (inline)

  Middleware
    errorHandler  (global, src/api.ts:15)
  ```

  - **Routes.** `app.get()`, `post()`, `put()`, `patch()` and `delete()` on an application built with `micro()`, and `Route.get()` and its like, `Route.define()` included, on one built with `createMicroAPI()`. Each has its method, its path with the application's prefix (`micro({ globalPrefix })`, `setGlobalRoutePrefix()`), the name of its handler or `(inline)`, its middleware, and the schema given to `validateBody()` as its body.
  - **Middleware.** `app.use()` and `app.setErrorHandler()`, listed like the middleware an application class sets up. A middleware mounted under a path, `app.use("/admin", requireAdmin)`, has the scope `path`.
  - **Across files.** The application is followed where it is imported by its name, where it is handed to a function as a `MicroApp`, and through chained calls.

  In the JSON report such a route has an `app` member, what it is registered on, and no `controller`: it has none. A route declared on a controller is reported as before. `schemaVersion` stays 1.

  What cannot be read is said, in `notRead` and under "Not in this report": a route whose path is not written as a string, and an application on which no route was found, because it is reached under a name the scan does not follow.

- Introspection and Route performance adjustments

## 4.4.0

### Minor Changes

- 5740bed: `expressots inspect` prints the project's structure in one call: routes, controllers, services, providers, middleware, modules, and who asks the container for what.

  Until now that picture existed only in the Studio UI, or had to be pieced
  together by reading the source file by file. `expressots inspect` prints it as
  text; `expressots inspect --json` prints one JSON object and nothing else, so it
  can be piped into a parser.

  - Read from source: nothing in the project is executed, and no application has
    to be running. It shows what the code declares.
  - Routes are listed as the application serves them, with the global prefix
    applied, each with its controller, handler, file and line, and the class of
    its body when one is declared.
  - File paths are relative to the project and every list is sorted, so the
    output is the same on any machine and can be compared between runs.
  - `--src <path>` picks the folder to scan (default `./src`). A folder that
    does not exist is an error, not an empty report.

  It needs `@expressots/studio` in the project and does not install it for you.

  The report carries `"schemaVersion": 1`. Fields may be added without changing
  it; a renamed or removed field will change it.

- Errors that say what to change, check and inspect, one JSON error shape.

### Patch Changes

- d4a92e2: Raise dependency versions to patched releases.

  - `@expressots/cli`: `cross-spawn` 7.1.2 (command injection on Windows when
    spawning batch files) and `glob` 14.0.7.
  - `@expressots/adapter-express`: `qs` ^6.16.1.
  - `@expressots/studio-agent`: `glob` ^14.0.6.

- bb563dd: Studio's diff coverage finds the changed lines when the project's path is
  spelled differently from the way git spells it.

  git reports the repository root its own way: links resolved and, on Windows,
  short names (`RUNNER~1`) expanded and the drive letter in upper case. The
  changed files were matched to the coverage report by comparing the two paths
  as text, so a project opened through a link, or from a terminal that reports
  `c:\`, matched nothing and diff coverage showed no changed lines at all. Both
  paths now go through one spelling before they are compared.

  git is also run directly on Windows now, not through the command interpreter,
  which rewrote the arguments it was given.

- 79713f2: Move Studio to current dependency lines.

  - `@expressots/studio-agent`: OpenTelemetry moves to the current SDK line
    (`@opentelemetry/api` 1.10, `sdk-node` 0.301, `resources` 3,
    `auto-instrumentations-node` 0.83). The deprecated
    `@opentelemetry/sdk-trace-node` is replaced by `@opentelemetry/sdk-trace`.
  - `@expressots/studio`: `open` 11.

## 4.3.1

### Patch Changes

- Studio accepts local connections only and no longer records credentials.
- 92fd135: Restrict who can connect to the Studio agent.

  The agent's WebSocket server now binds to `127.0.0.1` instead of every network
  interface, accepts browser connections only from loopback origins (or ones
  listed in `EXPRESSOTS_STUDIO_ALLOWED_ORIGINS`), and supports a connection token
  (`EXPRESSOTS_STUDIO_TOKEN`). Binding to another interface with
  `EXPRESSOTS_STUDIO_HOST` requires a token; one is generated and printed when
  none is set.

  Recorded exchanges no longer store credentials. `Authorization`, `Cookie`,
  `Set-Cookie` and API-key header values, all cookie values, and well-known
  credential fields in JSON bodies (`password`, `token`, `access_token`,
  `client_secret`, `apiKey` and similar) are replaced with `[REDACTED]`, in
  requests and responses. Exchanges recorded by an earlier version are cleaned
  the first time the agent starts. Replaying a recorded request sends it without
  those values. Set `EXPRESSOTS_STUDIO_REDACT=false` to keep the previous
  behaviour.

  Request bodies are now recorded. The agent's middleware runs ahead of the
  application's body parser, so the parsed body was never captured; it is now
  stored once the request has been handled, with the same redaction.

  The agent also writes a `.gitignore` into `.studio/`, and the project
  templates ignore that directory, so the recording database is not committed.

  The Studio UI server binds to `127.0.0.1` as well. Set
  `EXPRESSOTS_STUDIO_UI_HOST` to serve it on another interface. Settings now
  says how to pass a token in the agent URL.

  If you run Studio against an agent inside a container or VM, set
  `EXPRESSOTS_STUDIO_HOST=0.0.0.0` and pass the token from Studio by adding
  `?token=<value>` to the agent URL.

## 4.3.0

### Minor Changes

- Release v4.3.0

## 4.2.1

### Patch Changes

- Release v4.2.1

## 4.2.0

### Minor Changes

- Cloudflare workers + small fixes on adapter

## 4.1.1

### Patch Changes

- Readme tags update

## 4.1.0

### Minor Changes

- Project monorepo & small fixes
