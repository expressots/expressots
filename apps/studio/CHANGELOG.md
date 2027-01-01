# @expressots/studio

## 5.1.0

### Minor Changes

- Release v5.1.0

### Patch Changes

- Updated dependencies
  - @expressots/studio-agent@5.1.0

## 5.0.1

### Patch Changes

- e2bdcd1: The package contains its `CHANGELOG.md`, as the other packages do.
- Release v5.0.1
- d546b38: Studio stays out of the application's way, and says what really happened.

  - **The port is taken:** the application starts without waiting. `start()` of the agent rejects at once instead of after about four seconds, and the log names the port and `EXPRESSOTS_STUDIO_PORT`, as before.
  - **The database of recorded requests is locked,** for example by a second application in the same folder: the application's requests are answered as always. They got a 500. The log and Studio name the file and what helps, and recording goes on when the file is free.
  - **Coverage of changed lines:** "Not a git repository" is only said of a folder that is none. A time limit, a git that cannot be started and any other refusal of git are named as what they are.

- Updated dependencies [e2bdcd1]
- Updated dependencies
- Updated dependencies [d546b38]
  - @expressots/studio-agent@5.0.1

## 5.0.0

### Major Changes

- 7bcb713: Needs Node.js 22 or newer.

### Patch Changes

- Release v5.0.0
- a7df210: "Copy as fetch()" gives code that stays whole wherever it is pasted: `<` and the line separators U+2028 and U+2029 in a recorded URL, header or body are written as escapes, so a recorded `</script>` cannot end the script of a page. A line break in a recorded content type can no longer end the comment that the copied `fetch()` or cURL command starts with.
- 7537f78: Studio's page connects to the port given with `--agent-port`, also with `--standalone`. Before, it always called port 3334. A stored agent URL of this machine takes the new port and keeps its token; the URL of another machine stays. A port that is not a whole number from 1 to 65535 stops the start with a message.
- 7537f78: "Resume recording" no longer turns on without storing anything. On a Node.js without built-in SQLite the agent refuses, recording stays off, and Studio shows why and which Node.js to use: 24 or later, or 22.13 or a later 22. The same goes for a database that cannot be opened. An agent started with `enableRecording: false` now stores requests once recording is resumed.
- Updated dependencies
- Updated dependencies [3039c45]
- Updated dependencies [7bcb713]
- Updated dependencies [64f5cb2]
- Updated dependencies [7537f78]
- Updated dependencies [3474b28]
- Updated dependencies [ca35cd5]
- Updated dependencies [636eaf3]
- Updated dependencies [035cb79]
  - @expressots/studio-agent@5.0.0

## 5.0.0-rc.2

### Major Changes

- Release v5.0.0-rc.2

### Patch Changes

- Updated dependencies [3039c45]
- Updated dependencies [64f5cb2]
- Updated dependencies
  - @expressots/studio-agent@5.0.0-rc.2

## 5.0.0-rc.1

### Major Changes

- 7bcb713: Needs Node.js 22 or newer.
- Release v5.0.0-rc.1

### Patch Changes

- a7df210: "Copy as fetch()" gives code that stays whole wherever it is pasted: `<` and the line separators U+2028 and U+2029 in a recorded URL, header or body are written as escapes, so a recorded `</script>` cannot end the script of a page. A line break in a recorded content type can no longer end the comment that the copied `fetch()` or cURL command starts with.
- 7537f78: Studio's page connects to the port given with `--agent-port`, also with `--standalone`. Before, it always called port 3334. A stored agent URL of this machine takes the new port and keeps its token; the URL of another machine stays. A port that is not a whole number from 1 to 65535 stops the start with a message.
- 7537f78: "Resume recording" no longer turns on without storing anything. On a Node.js without built-in SQLite the agent refuses, recording stays off, and Studio shows why and which Node.js to use: 24 or later, or 22.13 or a later 22. The same goes for a database that cannot be opened. An agent started with `enableRecording: false` now stores requests once recording is resumed.
- Updated dependencies [7bcb713]
- Updated dependencies
- Updated dependencies [7537f78]
- Updated dependencies [3474b28]
- Updated dependencies [ca35cd5]
- Updated dependencies [636eaf3]
- Updated dependencies [035cb79]
  - @expressots/studio-agent@5.0.0-rc.1

## 4.6.4

### Patch Changes

- Release v4.6.4
- Updated dependencies
  - @expressots/studio-agent@4.6.4

## 4.6.3

### Patch Changes

- Release v4.6.3
- Updated dependencies
  - @expressots/studio-agent@4.6.3

## 4.6.2

### Patch Changes

- Release v4.6.2
- a8eca9f: The Studio agent answers only when it is called by a name of this machine, the API client shows a redirect as the answer, and the coverage view reads only files of the coverage report.

  - **Names.** Without a token, the agent answers to `localhost`, `127.0.0.1` and `[::1]`, on any port. If you call it by another name, such as one from your hosts file, add an origin with that name to `EXPRESSOTS_STUDIO_ALLOWED_ORIGINS` (`http://studio.test:3333`), or set `EXPRESSOTS_STUDIO_TOKEN`: then every name is answered. The name and the origin are looked at for every request. A refused one gets a `403` that says what to add, and the application logs that once for each name.
  - **API client.** A redirect is shown with its status, headers and `Location`, and is not followed, as in a replay. To see where it leads, send a request to that address.
  - **Coverage.** A source file is shown when the last coverage report lists it and it is inside the project folder, also after links are followed. Otherwise the view says which of the two is missing.
  - The agent no longer serves the files of the Socket.IO client under `/socket.io/`. Studio brings its own.

- b985432: `expressots-studio clean` removes only the files Studio wrote, wherever `--db-path` points. Before, it removed the whole folder of `--db-path`: with `--db-path x.db` that was the project itself. It now lists what it removed, and what it left and why. The folder `.studio` goes only when it is empty afterwards. `coverage.json`, which you write yourself, stays, and so do symbolic links and files that are not Studio's. When `--db-path` names a folder, or a file cannot be removed, the command says what to do and exits with code 1.
- 5fc64c4: Error texts in Studio are red and success texts in a comparison green again: the theme now has the shades `error-300`, `error-400` and `success-400`, and the 12% tint behind two icons.
- 2a76b13: Studio says next to the refresh button when a scan that it asked for failed, until a scan works again.
- Updated dependencies
- Updated dependencies [45406b2]
- Updated dependencies [a8eca9f]
- Updated dependencies [b985432]
- Updated dependencies [2a76b13]
- Updated dependencies [2a76b13]
- Updated dependencies [5fc64c4]
  - @expressots/studio-agent@4.6.2

## 4.6.1

### Patch Changes

- Release v4.6.1
- 4b2e983: A second application on the same machine says in one line that the Studio agent's port is taken, probably by another application's agent, and that `EXPRESSOTS_STUDIO_PORT` gives this one another port. It runs on without Studio, and its requests are not recorded or traced. The tries before that, for a restart by `tsx watch`, are made without a message. `expressots-studio start --standalone` names its option, `--agent-port`.
- 6fa38b0: Studio says why a body is not recorded, in the place of the body: it is binary, compressed, larger than 1 MiB or a stream, or the application did not parse it or read it as raw bytes. A replay of such a request is refused with that reason, and "Copy as cURL", "Copy as fetch()" and the snapshot name it. The comparison of a replay shows the reason too, and does not count that body as a difference. Exchanges of an earlier version stay as they are.

  A request or response over 1 MiB whose body nobody reads to its end is recorded with its answer.

- a22edce: Studio shows the trace of a request as soon as it arrives, about a second after the response, also in an open detail view. Before, it appeared only when the list was fetched again. While the trace is on its way the detail view says so, and after five seconds it says that none has arrived and why.
- 6fa38b0: "Copy as OpenAPI" names the content type that was recorded, for the request and for the response, such as `application/x-www-form-urlencoded` or `application/problem+json`. A body recorded without a type is named JSON.
- a22edce: The values of query parameters such as `token` are blanked like those of bodies: `GET /reset?token=abc` is recorded and shown as `/reset?token=[REDACTED]`.

  - The names are those of bodies, plus `sig`, `signature` and similar. `code`, `state` and `key` are blanked only when the value looks generated (16 characters or more, with a digit), so `?code=DE` stays readable. Names and empty values stay.
  - It applies to the recorded address and query, and to addresses in headers (`Referer`, `Location`), in strings of a body (the `instance` of an error) and in captured log lines. `EXPRESSOTS_STUDIO_REDACT=false` turns it off.
  - A replay leaves a blanked parameter out, as it does with headers.
  - What an earlier version has recorded, traces included, is cleaned when the agent starts.
  - "Copy as cURL" adds `--globoff` when the address has brackets, so `ids[]=1` and a blanked value work. An exported snapshot names the agent's address without its query.

- 6113f4f: A replay sends the request that was recorded. A form is sent as a form and text as that text, where both went out as JSON. `0`, `false`, `""`, `null` and a body with `GET` are sent too, and a request that came packed or in pieces can be replayed. The replay goes to the port the application listens on, with the recorded `Host`, so it also works behind a mapped port. It does not follow redirects and gives up after 30 seconds. A `multipart/form-data` request is refused with the reason, because its files are not recorded. "Copy as cURL" and "Copy as fetch()" write the body by the same rules. JSON that no parser read has its credentials blanked like parsed JSON.
- Updated dependencies
- Updated dependencies [4b2e983]
- Updated dependencies [6fa38b0]
- Updated dependencies [4b2e983]
- Updated dependencies [6fa38b0]
- Updated dependencies [4b2e983]
- Updated dependencies [6fa38b0]
- Updated dependencies [6113f4f]
- Updated dependencies [a22edce]
- Updated dependencies [4b2e983]
- Updated dependencies [6fa38b0]
- Updated dependencies [6113f4f]
- Updated dependencies [6fa38b0]
- Updated dependencies [60cebea]
- Updated dependencies [6fa38b0]
  - @expressots/studio-agent@4.6.1

## 4.6.0

### Minor Changes

- v5 preview, expressots upgrade and six security fixes for v4

### Patch Changes

- Updated dependencies
- Updated dependencies [56b4d8a]
- Updated dependencies [5eb013c]
- Updated dependencies [b7d3d07]
  - @expressots/studio-agent@4.6.0

## 4.5.2

### Patch Changes

- ExpressoTS 4.5.2 fixes two things: console.error(err) in an application class prints the error and its stack again instead of {} (most visible in production with Express 5.3.0), and a validation error now names a key the schema doesn't allow in its field.
- Updated dependencies
  - @expressots/studio-agent@4.5.2

## 4.5.1

### Patch Changes

- `@expressots/micro` on AWS Lambda without `NODE_ENV` now answers errors as production, with no error messages or nearby routes leaked, matching core; and `cloudflareBindings<Env>()` in adapter-express accepts optional bindings under `strictNullChecks`.
- Updated dependencies
  - @expressots/studio-agent@4.5.1

## 4.5.0

### Minor Changes

- 4.5.0: a new fetch-native runtime, `@expressots/micro`, with typed Cloudflare bindings and a Node adapter. New Cloudflare Workers are built on it at 6 KiB, against about 202 KiB, with no `nodejs_compat`. Workers and Lambda with no `NODE_ENV` no longer send error details to clients. Existing applications are otherwise unchanged.

### Patch Changes

- Updated dependencies
  - @expressots/studio-agent@4.5.0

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
- Updated dependencies [2fa89e2]
- Updated dependencies [e02364c]
- Updated dependencies
  - @expressots/studio-agent@4.4.1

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

- 79713f2: Move Studio to current dependency lines.

  - `@expressots/studio-agent`: OpenTelemetry moves to the current SDK line
    (`@opentelemetry/api` 1.10, `sdk-node` 0.301, `resources` 3,
    `auto-instrumentations-node` 0.83). The deprecated
    `@opentelemetry/sdk-trace-node` is replaced by `@opentelemetry/sdk-trace`.
  - `@expressots/studio`: `open` 11.

- Updated dependencies [d4a92e2]
- Updated dependencies [bb563dd]
- Updated dependencies [5740bed]
- Updated dependencies
- Updated dependencies [79713f2]
  - @expressots/studio-agent@4.4.0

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

- Updated dependencies
- Updated dependencies [92fd135]
  - @expressots/studio-agent@4.3.1

## 4.3.0

### Minor Changes

- Release v4.3.0

### Patch Changes

- Updated dependencies
  - @expressots/studio-agent@4.3.0

## 4.2.1

### Patch Changes

- Release v4.2.1
- Updated dependencies
  - @expressots/studio-agent@4.2.1

## 4.2.0

### Minor Changes

- Cloudflare workers + small fixes on adapter

### Patch Changes

- Updated dependencies
  - @expressots/studio-agent@4.2.0

## 4.1.1

### Patch Changes

- Readme tags update
- Updated dependencies
  - @expressots/studio-agent@4.1.1

## 4.1.0

### Minor Changes

- Project monorepo & small fixes

### Patch Changes

- Updated dependencies
  - @expressots/studio-agent@4.1.0
