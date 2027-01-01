# @expressots/studio-agent

## 5.1.0

### Minor Changes

- Release v5.1.0

## 5.0.1

### Patch Changes

- e2bdcd1: The package contains its `CHANGELOG.md`, as the other packages do.
- Release v5.0.1
- d546b38: Studio stays out of the application's way, and says what really happened.

  - **The port is taken:** the application starts without waiting. `start()` of the agent rejects at once instead of after about four seconds, and the log names the port and `EXPRESSOTS_STUDIO_PORT`, as before.
  - **The database of recorded requests is locked,** for example by a second application in the same folder: the application's requests are answered as always. They got a 500. The log and Studio name the file and what helps, and recording goes on when the file is free.
  - **Coverage of changed lines:** "Not a git repository" is only said of a folder that is none. A time limit, a git that cannot be started and any other refusal of git are named as what they are.

## 5.0.0

### Major Changes

- 7bcb713: Needs Node.js 22 or newer.

### Patch Changes

- Release v5.0.0
- 3039c45: They find files with `glob` 15 instead of 14. The files found are the same. An installation has two packages fewer: `glob` no longer needs `minipass` and `lru-cache`.
- 64f5cb2: A project installed on 4.6 moves to 5.0 with a plain `npm install`, with `node_modules` and the lock file in place. `npm install` stopped with `ERESOLVE` when the project had ExpressoTS Studio and only some of its packages moved: the optional peers between the adapter, `@expressots/studio-agent` and core refused 4.x, as did that of `@expressots/micro`. They accept it now. The adapter still needs core 5, and an adapter below 5 beside `@expressots/compat` 5 is still refused with `EXP4018`.

  To try a release candidate in such a project with npm, set every `@expressots/*` package to it and run `npm install --legacy-peer-deps` once: the installed `@expressots/studio-agent` 4 accepts 5.0.0 and none of its candidates. `expressots upgrade --write` of a candidate prints that command.

- 7537f78: "Resume recording" no longer turns on without storing anything. On a Node.js without built-in SQLite the agent refuses, recording stays off, and Studio shows why and which Node.js to use: 24 or later, or 22.13 or a later 22. The same goes for a database that cannot be opened. An agent started with `enableRecording: false` now stores requests once recording is resumed.
- 3474b28: `stop()` ends the commands that the Studio agent runs: `git`, `npm audit` and a coverage run, each with all the processes it started. No further command, report or advisory lookup follows. Before, they went on, and kept the application from ending for as long as they took. A command that ignores the request to end is killed after a second. The time limits of these commands end them in the same way, where only the first process was ended before.

  An "Apply fix" that runs is not cut short, as that can leave `node_modules` or the lockfile half written. It finishes alone, also after the application has ended, and does not keep it open. An agent that starts again in the same process refuses a second fix until then.

  To read the diff coverage, the agent no longer refreshes git's index.

  A signal such as Ctrl+C ends the running commands too, and leaves the application to its own listeners.

  The agent no longer sends OpenTelemetry metrics and logs to `localhost:4318`, which nobody asked for, and which could hold a stopped application open for seconds. They are sent only when the environment asks for them: `OTEL_EXPORTER_OTLP_ENDPOINT`, or for one of the two `OTEL_METRICS_EXPORTER` or `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT`, and `OTEL_LOGS_EXPORTER` or `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT`.

- ca35cd5: A coverage run or an "Apply fix" that the Studio agent ends at its time limit always has `exitCode: null`. When the process was gone at once, as on Windows, the result carried the exit code of being ended, such as 1, and read as if the command had failed by itself. An `npm audit` that is ended at its limit is now reported as "npm audit did not finish", and no longer as invalid JSON or with an exit code.
- 636eaf3: Studio shows "production" for a v5 or micro application without `NODE_ENV`, as the application itself takes it since 5.0. It showed "development". An application on v4 keeps "development", which v4 takes.
- 035cb79: v5 is no longer called a preview.

  - **core, compat:** `FrameworkErrorCodeInfo` has no `preview` field any more, and no entry of `frameworkErrorCodes` carries it: every code is stable. Code that read `preview` can drop it.
  - **core:** `llms.txt` lists every error code a v5 project can meet, with what to do about it.
  - **cli:** `expressots check --help` says "v5 project". The v5 starter's `docs/agents.md` has the same list of codes, and the first command in its `AGENTS.md` also works in a project without the sample's `src/audit`.
  - **micro, adapter-express, studio-agent:** the README files and a type's comment name `@expressots/core`, not `@expressots/core/next`.

## 5.0.0-rc.2

### Major Changes

- Release v5.0.0-rc.2

### Patch Changes

- 3039c45: They find files with `glob` 15 instead of 14. The files found are the same. An installation has two packages fewer: `glob` no longer needs `minipass` and `lru-cache`.
- 64f5cb2: A project installed on 4.6 moves to 5.0 with a plain `npm install`, with `node_modules` and the lock file in place. `npm install` stopped with `ERESOLVE` when the project had ExpressoTS Studio and only some of its packages moved: the optional peers between the adapter, `@expressots/studio-agent` and core refused 4.x, as did that of `@expressots/micro`. They accept it now. The adapter still needs core 5, and an adapter below 5 beside `@expressots/compat` 5 is still refused with `EXP4018`.

  To try a release candidate in such a project with npm, set every `@expressots/*` package to it and run `npm install --legacy-peer-deps` once: the installed `@expressots/studio-agent` 4 accepts 5.0.0 and none of its candidates. `expressots upgrade --write` of a candidate prints that command.

## 5.0.0-rc.1

### Major Changes

- 7bcb713: Needs Node.js 22 or newer.
- Release v5.0.0-rc.1

### Patch Changes

- 7537f78: "Resume recording" no longer turns on without storing anything. On a Node.js without built-in SQLite the agent refuses, recording stays off, and Studio shows why and which Node.js to use: 24 or later, or 22.13 or a later 22. The same goes for a database that cannot be opened. An agent started with `enableRecording: false` now stores requests once recording is resumed.
- 3474b28: `stop()` ends the commands that the Studio agent runs: `git`, `npm audit` and a coverage run, each with all the processes it started. No further command, report or advisory lookup follows. Before, they went on, and kept the application from ending for as long as they took. A command that ignores the request to end is killed after a second. The time limits of these commands end them in the same way, where only the first process was ended before.

  An "Apply fix" that runs is not cut short, as that can leave `node_modules` or the lockfile half written. It finishes alone, also after the application has ended, and does not keep it open. An agent that starts again in the same process refuses a second fix until then.

  To read the diff coverage, the agent no longer refreshes git's index.

  A signal such as Ctrl+C ends the running commands too, and leaves the application to its own listeners.

  The agent no longer sends OpenTelemetry metrics and logs to `localhost:4318`, which nobody asked for, and which could hold a stopped application open for seconds. They are sent only when the environment asks for them: `OTEL_EXPORTER_OTLP_ENDPOINT`, or for one of the two `OTEL_METRICS_EXPORTER` or `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT`, and `OTEL_LOGS_EXPORTER` or `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT`.

- ca35cd5: A coverage run or an "Apply fix" that the Studio agent ends at its time limit always has `exitCode: null`. When the process was gone at once, as on Windows, the result carried the exit code of being ended, such as 1, and read as if the command had failed by itself. An `npm audit` that is ended at its limit is now reported as "npm audit did not finish", and no longer as invalid JSON or with an exit code.
- 636eaf3: Studio shows "production" for a v5 or micro application without `NODE_ENV`, as the application itself takes it since 5.0. It showed "development". An application on v4 keeps "development", which v4 takes.
- 035cb79: v5 is no longer called a preview.

  - **core, compat:** `FrameworkErrorCodeInfo` has no `preview` field any more, and no entry of `frameworkErrorCodes` carries it: every code is stable. Code that read `preview` can drop it.
  - **core:** `llms.txt` lists every error code a v5 project can meet, with what to do about it.
  - **cli:** `expressots check --help` says "v5 project". The v5 starter's `docs/agents.md` has the same list of codes, and the first command in its `AGENTS.md` also works in a project without the sample's `src/audit`.
  - **micro, adapter-express, studio-agent:** the README files and a type's comment name `@expressots/core`, not `@expressots/core/next`.

- Updated dependencies [87e8894]
- Updated dependencies [636eaf3]
- Updated dependencies [65ac412]
- Updated dependencies [7a0bd5e]
- Updated dependencies [52e44b1]
- Updated dependencies [752cb89]
- Updated dependencies [9e49132]
- Updated dependencies [d340d5a]
- Updated dependencies [26dac32]
- Updated dependencies [29c6a7d]
- Updated dependencies [70eeff6]
- Updated dependencies [e498faa]
- Updated dependencies [0569e44]
- Updated dependencies [709f6dd]
- Updated dependencies [9bbc9ae]
- Updated dependencies
- Updated dependencies [be8def2]
- Updated dependencies [a87296b]
- Updated dependencies [f76c926]
- Updated dependencies [42073cb]
- Updated dependencies [340b14e]
- Updated dependencies [035cb79]
- Updated dependencies [94d77f0]
- Updated dependencies [b26f4e4]
- Updated dependencies [7d63793]
  - @expressots/core@5.0.0-rc.1

## 4.6.4

### Patch Changes

- Release v4.6.4

## 4.6.3

### Patch Changes

- Release v4.6.3

## 4.6.2

### Patch Changes

- Release v4.6.2
- 45406b2: A recorded request shows its cookies under the names the application was sent: only the "; " between two cookies is removed, and every name is recorded, also `__proto__`. "Apply fix" checks the name and the version of a package against npm's rules before it starts `npm install`, and a refusal names the value and what is allowed. `buildFixArgs()` and `runFix()` take one exact version, such as `1.2.3`, not a range or a tag.
- a8eca9f: The Studio agent answers only when it is called by a name of this machine, the API client shows a redirect as the answer, and the coverage view reads only files of the coverage report.

  - **Names.** Without a token, the agent answers to `localhost`, `127.0.0.1` and `[::1]`, on any port. If you call it by another name, such as one from your hosts file, add an origin with that name to `EXPRESSOTS_STUDIO_ALLOWED_ORIGINS` (`http://studio.test:3333`), or set `EXPRESSOTS_STUDIO_TOKEN`: then every name is answered. The name and the origin are looked at for every request. A refused one gets a `403` that says what to add, and the application logs that once for each name.
  - **API client.** A redirect is shown with its status, headers and `Location`, and is not followed, as in a replay. To see where it leads, send a request to that address.
  - **Coverage.** A source file is shown when the last coverage report lists it and it is inside the project folder, also after links are followed. Otherwise the view says which of the two is missing.
  - The agent no longer serves the files of the Socket.IO client under `/socket.io/`. Studio brings its own.

- b985432: `expressots-studio clean` removes only the files Studio wrote, wherever `--db-path` points. Before, it removed the whole folder of `--db-path`: with `--db-path x.db` that was the project itself. It now lists what it removed, and what it left and why. The folder `.studio` goes only when it is empty afterwards. `coverage.json`, which you write yourself, stays, and so do symbolic links and files that are not Studio's. When `--db-path` names a folder, or a file cannot be removed, the command says what to do and exits with code 1.
- 2a76b13: The Studio agent runs one project scan at a time. `rescan` messages, file changes and calls of `scanRoutes()` that come in while a scan runs share one more scan after it, which reads the newest files. Before, each started a scan of its own. A client whose `rescan` fails gets an `error` message, and `stop()` starts no further scan.
- 2a76b13: A response that an Express application writes in pieces (`res.write()` and then `res.end(last)`) is no longer recorded as its last piece only, and bytes that are not UTF-8 text, such as an image, are no longer recorded as text. Studio says why such a body is not recorded, and the comparison of a replay does not count it as a difference. `res.end(callback)` is recorded as an empty answer, `res.end(text, "base64")` as the text it sends, and an answer to `HEAD` without a body.
- 5fc64c4: Studio shows the full path of routes on a router that the application mounted by hand, also with `router` 2.3.0 (Express 5.3.0), and no longer puts the global prefix before routes outside it.

  A route given a list of paths, `app.get(["/a", "/b"])`, shows as one route for each path, not as `/a,/b`.

## 4.6.1

### Patch Changes

- Release v4.6.1
- 4b2e983: A second application on the same machine says in one line that the Studio agent's port is taken, probably by another application's agent, and that `EXPRESSOTS_STUDIO_PORT` gives this one another port. It runs on without Studio, and its requests are not recorded or traced. The tries before that, for a restart by `tsx watch`, are made without a message. `expressots-studio start --standalone` names its option, `--agent-port`.
- 6fa38b0: A refresh that the Studio agent starts by itself (coverage, security, metrics, traces, routes) and that fails is one line in the log, and the application runs on. The next refresh runs as usual. A coverage or security report that did not arrive is sent with it; a trace that could not be reported is left out, and the traces after it are reported.
- 4b2e983: Studio blanks more names, by one rule for headers, bodies, queries and forms. A name that ends in `token` counts (`inviteToken`, `verification_token`), and so do `otp` and `hmac`; `ticket` does when its value looks generated. So do `passphrase`, `passcode`, `secret_key`, `secret_access_key`, a password or signature with a number or `confirmation` after it (`password2`, `password_confirmation`, `X-Hub-Signature-256`), and `tokens` as a whole unless it is a number. The names that so far counted only in queries (`signature`, `sig`, and `code`, `state` and `key` with a generated value) now apply to bodies and headers too.

  Tokens for pages and sync (`pageToken`, `next_token`, `continuationToken`, `syncToken`) and amounts (`max_tokens`, `totalTokens`, `tokenCount`, `costPerToken`) stay readable. A value looks generated when it has 16 characters or more without a space, with a digit, so a sentence stays readable. An empty value stays empty. What an earlier version has recorded is cleaned when the agent starts.

- 6fa38b0: Studio blanks a signature whose name ends in its digest, such as `X-Shopify-Hmac-Sha256` or `signatureSha512`, as it does `X-Hub-Signature-256`. A plain `sha256` or `contentSha256` stays readable. What an earlier version has recorded is cleaned when the agent starts.
- 4b2e983: The fields of an `application/x-www-form-urlencoded` body are blanked like the parameters of a query: `user=ada&password=abc` is recorded and shown as `user=ada&password=[REDACTED]`. This applies to requests and responses, and to replays. Text fields of a `multipart/form-data` body that a parser put into `req.body` are treated by the same names. What an earlier version has recorded is cleaned when the agent starts.
- 6fa38b0: Studio says why a body is not recorded, in the place of the body: it is binary, compressed, larger than 1 MiB or a stream, or the application did not parse it or read it as raw bytes. A replay of such a request is refused with that reason, and "Copy as cURL", "Copy as fetch()" and the snapshot name it. The comparison of a replay shows the reason too, and does not count that body as a difference. Exchanges of an earlier version stay as they are.

  A request or response over 1 MiB whose body nobody reads to its end is recorded with its answer.

- 6113f4f: A message from a Studio client that the agent cannot read gets an answer that says which field is wrong, and one that fails inside the agent gets an answer too: in the message the client waits for, such as `replay_result`, or else in `error`. The agent logs one line that names the message. `get_exchanges` and `search_exchanges` use their defaults for a `limit` or an `offset` that is no whole number, and list up to 1000 exchanges at a time.
- a22edce: The values of query parameters such as `token` are blanked like those of bodies: `GET /reset?token=abc` is recorded and shown as `/reset?token=[REDACTED]`.

  - The names are those of bodies, plus `sig`, `signature` and similar. `code`, `state` and `key` are blanked only when the value looks generated (16 characters or more, with a digit), so `?code=DE` stays readable. Names and empty values stay.
  - It applies to the recorded address and query, and to addresses in headers (`Referer`, `Location`), in strings of a body (the `instance` of an error) and in captured log lines. `EXPRESSOTS_STUDIO_REDACT=false` turns it off.
  - A replay leaves a blanked parameter out, as it does with headers.
  - What an earlier version has recorded, traces included, is cleaned when the agent starts.
  - "Copy as cURL" adds `--globoff` when the address has brackets, so `ids[]=1` and a blanked value work. An exported snapshot names the agent's address without its query.

- 4b2e983: Recording a request costs the same however many are stored: a median of about 0.13 ms at 1000 and at 5000 stored exchanges, where it was 0.4 ms and 4.8 ms. The database has an index for the trace of a request, added to an existing one at start, and old exchanges are deleted in batches: up to 50 more than `maxRecordedExchanges`, or 5 % of it when that is less, are stored in between. The trace of a request that is no longer stored is not kept.
- 6fa38b0: Recording is switched by `true` or `false` only. A message without either is answered with what it has to be, and recording stays as it is.
- 6113f4f: A replay sends the request that was recorded. A form is sent as a form and text as that text, where both went out as JSON. `0`, `false`, `""`, `null` and a body with `GET` are sent too, and a request that came packed or in pieces can be replayed. The replay goes to the port the application listens on, with the recorded `Host`, so it also works behind a mapped port. It does not follow redirects and gives up after 30 seconds. A `multipart/form-data` request is refused with the reason, because its files are not recorded. "Copy as cURL" and "Copy as fetch()" write the body by the same rules. JSON that no parser read has its credentials blanked like parsed JSON.
- 6fa38b0: A replay goes to the application on this machine, at the port the agent was given, the one that requests come in on (Express, Bun), or `PORT`. While none of them is known, nothing is sent, and the answer names the `appPort` option and the `PORT` variable.

  If you create the agent yourself, pass `appPort`. Without it and without `PORT`, an agent on Express or Bun knows the port once a request has come in, so after a restart a stored exchange can be replayed after the first request, and the answer says so. On Deno one of the two settings is needed.

- 60cebea: Studio records one trace for every incoming request, from Express and from a fetch handler, with recording on or off: method, path or route, status, duration, and the calls made while answering as child spans. Before, a request had no trace. Query strings, headers, cookies and bodies stay out of spans, a slow request is no longer split in two, a trace is stored with its recorded request, and the agent's own requests are not traced. An agent started again in the same process traces again. A recorded request's `traceId` is now the id of its trace, no longer the `x-trace-id` header.

  Recording a request no longer waits for the disk on every write, so a request with the agent on is faster than before.

  `@opentelemetry/core` is now a direct dependency. It was installed already.

- 6fa38b0: The OpenAPI drift of Studio is compared with a file inside the project folder, also after links are followed. A file that cannot be compared is answered with the reason: it is outside the project folder, cannot be read, or is not JSON. `expressots-studio emit-openapi --fail-on-drift` takes any path, as before.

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
