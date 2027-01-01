# @expressots/micro

## 5.1.0

### Minor Changes

- Release v5.1.0

## 5.0.1

### Patch Changes

- 7909ff3: A middleware and an interceptor can set a header on every answer. What `next()` gives them now has headers that can be changed, also when the handler returned `Response.redirect()`, `Response.error()` or an answer of `fetch()`: those became a 500 (`TypeError: immutable`). Status, body, `location` and every `set-cookie` stay, and a body is not read. Only an answer whose headers cannot be changed is copied, and only where a middleware or an interceptor gets it.
- aad4e6a: Mistakes that ended in an error without a fix now name one:

  - A function in `guards` or `interceptors`, and a `useClass` that is no class, stop the start with EXP4006. A provider that something needs and that has no `useClass`, `useValue` or `useFactory` stops it with EXP1016. Both were a `TypeError` without a code.
  - EXP1003 names `createApp()` where a guard, an interceptor or the authenticator itself is made per request. The name was empty.
  - The fixes of EXP1003 and EXP1008 also work for a class listed with `useClass`: list it with `scope: "application"`.
  - A handler that reads the request's body again, as with `request.formData()`, gets an error that points to the handler's `body`.

- a6836b9: `serve({ hostname })` with a name no address is found for, or with the address of another machine, rejects with `EXP4006`: it names the option and what to give, where Node's `getaddrinfo ENOTFOUND` and `listen EADDRNOTAVAIL` did not. Code that compared `error.code` with `"ENOTFOUND"`, `"EAI_AGAIN"` or `"EADDRNOTAVAIL"` compares it with `"EXP4006"` now.

  A read of the body in `waitUntil()` settles on Node also when the handler had answered before the body came and the client then left: it rejects, as it does before the answer.

  A body that is first read after the answer is given whole on Node, or the read rejects and says why. It could give an empty text, or the end of the body as if that were all of it: a body that nothing has begun to read is dropped with the answer. Begin to read it before the handler answers, as in `const body = ctx.body()`, and await that in `waitUntil()`.

- ce90dd4: The `type` of a problem document follows its `status`, also for an error whose text is withheld: an unexpected error with status 404 is `…/errors/not-found`, no longer `…/errors/internal-server-error` beside the title "Not Found". A status without a page of its own, such as 429 or 503, is `about:blank`. The text stays withheld, `errorCode` stays `EXP2002`, and the error is logged as before. A client that told these errors by their `type` reads `errorCode` now.
- Release v5.0.1
- 7909ff3: `serve()` rejects with EXP4003 also when the start of the application had failed before it, by `app.start()` or by a request to the exported handler. It rejected with the raw error.
- a6836b9: `rateLimit()` counts from zero for each `createTestApp()`, so a test no longer gets a 429 for the requests of an earlier one in its file. It takes both packages in this version.

## 5.0.0

### Major Changes

- 7a0bd5e: `@expressots/core` is v5, and v4's API is `@expressots/compat`.

  **A v4 application changes three lines in `package.json`, and its imports stay as they are:**

  ```diff
  -  "@expressots/core": "^4.6.0",
  -  "@expressots/adapter-express": "^4.6.0",
  -  "@expressots/shared": "^4.6.0",
  +  "@expressots/core": "npm:@expressots/compat@^5.0.0",
  +  "@expressots/adapter-express": "^5.0.0",
  +  "@expressots/shared": "^5.0.0",
  ```

  Set `@expressots/cli`, and `@expressots/studio` and `@expressots/studio-agent` where the project has them, to `^5.0.0` too.

  - **The first is forgotten:** the compiler names all three at `bootstrap`, `AppContainer`, `CreateModule` and `loadEnvSync`. With types unchecked, calling one or importing `@expressots/adapter-express` throws `EXP1012`. In an ES module Node stops at the name `EXP1012_core_is_not_v4`, and shows the fix beside it.
  - **The adapter stays at 4.x:** it brings a second copy of v4's core, and no package manager warns. `@OnEvent` handlers would be lost without a word, so the application does not start, and `expressots check` fails: `EXP4018`.

  Code that uses something 5.0.0 removed has to change too: `setEngine()` becomes `this.Middleware.render()`, and `SecurityContext`, which had no effect, goes. The notes of `@expressots/compat` 5.0.0 list what was removed.

  What changed in each package:

  - **core:** the root is what `@expressots/core/next` was, and `/next` stays as the same module. `createTestApp()` for v5 is in `/testing`. `/di`, `/render`, `/path-resolver` and the dependency on `reflect-metadata` are gone; `@expressots/micro` is the only dependency.
  - **compat:** has the API of `@expressots/core` 4.x without the exports and options that had no effect, and `/next` for v5 in the same project.
  - **adapter-express:** takes `@expressots/core` as a peer dependency. List it in your `package.json`.
  - **cli:** `expressots check` works with core 4.x, compat and v5, and reports `EXP4018` before it starts the application.
  - **All of them need Node.js 22 or newer.**

- e498faa: For those who used the v5 preview of 4.6: read `error.cause.code` where you read `error.code` of a provider's failed `bootstrap()` from `serve()`. Returning an error from a handler no longer compiles: throw it.

  - `serve()` rejects with EXP4003 when a provider's `bootstrap()` fails: `Db.bootstrap() failed: …`, with a fix. The error that `bootstrap()` threw is its `cause`.
  - A `bootstrap()` that waits for something nothing can settle no longer ends the process with 0 and no word: `serve()` names it and the process ends with 1.
  - `header()`, `body()` and `withBody()` on a test request say which name to use: `set(name, value)` or `send(value)`.

- 94d77f0: Requests are read, and answers named, more exactly. The first two points can break an application:

  - The method is taken as it is sent: `patch` is not `PATCH`. `fetch()` upper-cases `get`, `post`, `put`, `delete`, `head` and `options` itself.
  - `ctx.query` and a form's fields take any name as a plain name, also `constructor` and `__proto__`. The object has no prototype: write `"page" in query` or `Object.hasOwn(query, "page")`, not `query.hasOwnProperty("page")`. In a test, `toEqual` compares it with `{ page: "1" }`; `toStrictEqual` tells the two apart.
  - A malformed multipart body is answered with 400, not 500.
  - Bytes, a stream and a `Blob` without a type are sent as `application/octet-stream`. A `Blob` or `File` with a type keeps it; the README says how to send back a file someone uploaded.

- 709f6dd: - `micro().use(path, …)` refuses a path with a pattern, such as `"/admin/*"`, `"*"` or `"/api/:id"`, with `EXP4006`. The path is a plain prefix that covers itself and everything below it, and the error names the line to write: `use("/admin", …)`, or `use(…)` without a path for every request.
  - `serve()` and `toNodeHandler()` answer TRACE with 400 before the application sees it, with the light request too, as with `lightweight: false`.
- 82c6505: For those who used the v5 preview of 4.6: `shutdown.timeout` now limits the whole stop, 8 seconds by default.

  Requests that never end leave time for `stop()`, and a `stop()` that hangs leaves time for the v4 application behind it, whose `serverShutdown()` also runs when a v4 provider hangs. The log names what did not finish. A second Ctrl+C ends the process at once; a repeated SIGTERM still loses no request. A stop on a signal no longer cuts off a large answer that a slow client is still reading, on Bun too.

- 340b14e: v5: more failures name their fix, and more mistakes stop the start.

  Refused at start, each with a code, `requestedBy`, `why` and `fix`:

  - Options `createModule()` and `serve()` do not have, and a `port`, `fallback`, application or options of the wrong kind. `toNodeHandler()` refuses `port`, `hostname`, `studio` and `shutdown`, and names `serve()`.
  - `guards`, `interceptors`, `middleware`, `body`, `params`, `query` or `headers` that is written but undefined: nearly always two files that import each other, and the text says so. The same for `inject()`, a module or an entry of a module.
  - `guards`, `interceptors` and `middleware` that are no list, entries without `check()` or `intercept()`, and a schema that is no Standard Schema.
  - A route that can never answer, because an earlier one with a parameter takes all its requests: list `/users/me` before `/users/:id` (EXP1009). For the same route twice: delete one or change its path. Only a route that nothing can reach is refused.
  - `@controller` and `@GET` without `()` or a path, `requireRoles()` without a role, a role `defineRoles()` does not have, `anyGuards()` of what is no guard, and `on()` or `@onEvent()` without an event or a handler.

  An error's own text is part of a 500 only when the environment is `development` or `test`.

  `serve({ shutdown: { timeout } })` with a wrong timeout throws EXP4006, no longer a `RangeError`. An instance as `authenticate` is EXP1007, no longer EXP1001. A misspelled option is answered with the list of options. An option that is refused, `maxBodySize` too, is told by its name and its kind.

  `expressots generate` puts a new v5 route in front of the one that would take its requests, `/users/me` before `/users/:id`. Where the modules come in the other order it writes nothing and names the change to `createApp()`.

  `expressots upgrade` blocks a route that v4 never reaches, because an earlier one takes all its requests (`shadowed-route`), and names both. It does not reorder routes.

- 7d63793: **A v5 application whose `NODE_ENV` is not set now runs as production**, on Node, Bun and Deno too, as it already did on Cloudflare Workers and AWS Lambda. If you run v5 without `NODE_ENV`, you see general error texts, JSON log lines and no development warnings, and Studio does not start by itself. To get the details back while you develop, set `NODE_ENV=development`, for example in `.env`.

  - Only a written `development` or `test`, in `NODE_ENV` or in the `environment` option, shows details. An empty `NODE_ENV` counts as not set.
  - Test runners that do not set `NODE_ENV`, such as `node --test` and `deno test`, see production's texts too, unless the test uses `createTestApp()`.
  - `expressots dev` sets `development` for a v5 project when `NODE_ENV` is not set, and `expressots check` goes on naming unguarded routes.
  - v4 applications (`@expressots/compat`, `@expressots/adapter-express`) keep their rule: not set is development.

### Minor Changes

- 13f48d9: On Node, `serve()` and `toNodeHandler()` serve every connection in turn. A client may send its next requests on an HTTP/1.1 connection before the first is answered: up to 64 of them now start in one turn of the event loop, the next in the turns after it, and the other connections are served in between. The answers come in order, as before, and the connection stays open. Many streamed answers at once on a connection also no longer make Node print `MaxListenersExceededWarning`.

### Patch Changes

- Release v5.0.0
- d340d5a: Documentation only. `emit(event, { defer: true })` starts the listeners at once, so what they do before their first real wait delays the response. `status` in `describe()` is what the route names, else 200, also where it answers 204 because its handler returns nothing. micro's README says which wrong `Content-Length` is a 500 and which one closes the connection.
- a4bb7f5: On Node, a body that comes in many small pieces takes less memory in `request.text()`, `json()`, `arrayBuffer()`, `blob()`, `formData()` and `clone()`: about that of its bytes, as in `ctx.body()`, where each piece took about 220 bytes more. A handler that reads `request.body` as a stream gets what arrived together as one piece, and still gets it at once.
- 0569e44: - A path written in plain letters, such as `/café`, `/a b` or `/menü/:id`, matches what a browser sends for it: in routes, `app.use(path)`, `globalPrefix`, and v5's controllers and `prefix`. The encoded form, `/caf%C3%A9`, works as before. `routes()`, `describe()`, `expressots inspect` and the OpenAPI document show the path as you wrote it.
  - v5 stops at start (EXP1009) when two routes differ only in how a letter is written, `/café` and `/caf%C3%A9`. Two that differ in the case of a letter outside A to Z are two paths.
  - A body over `maxBodySize` is answered with 413 also when a middleware holds an unread `request.clone()`.
- 9e383c7: A server started with `serve()` always ends when it is stopped on Node 24 and 26. Before, `process.exit()` could now and then hang there, because of a problem in Node itself (nodejs/node#64274).
- 54844f5: A connection holds a bounded amount of finished answers that wait to be sent, 16 MiB, and is closed beyond it: the server sends the answer under way first, of which a client that is still sending may not get all, and a warning says so once. This holds for `serve()`, `toNodeHandler()`, `AppExpress`, `micro()` and `createMicroAPI()` on Node.
- 4048177: Four corrections for `serve()` and `toNodeHandler()` on Node, with light requests and with full ones:

  - **Studio starts only where the application's environment is development.** That is the `environment` given to `micro()` or `createApp()`, else `NODE_ENV`; it was `NODE_ENV` alone. `studio: true` still starts it in any environment.
  - **A request's body that the handler leaves unread or cancels no longer holds up the connection.** Up to 256 KiB of it is read and dropped, and the next request on the connection is answered. With more left, the answer is sent, the connection is ended, and the client has time to read the answer while it still sends: a 413 arrives. A stream the handler began to read and neither finished nor cancelled can still be read after the answer; up to 256 KiB of its rest is kept meanwhile, and the next request is answered. With more left, that request still waits for the reader, so cancel a stream you need no more of.
  - A client that leaves before its body is there is no longer logged as an error. `requestLog()` shows such a request with status 400. What the handler throws is logged as before.
  - A link-local peer (`fe80::1%eth0`) is answered when `trustProxy` is a list. Its zone is left out where addresses are compared, and stays in `clientAddress`. A list entry with a zone still stops the start, and the message now says to leave the zone out.

- 64f5cb2: A project installed on 4.6 moves to 5.0 with a plain `npm install`, with `node_modules` and the lock file in place. `npm install` stopped with `ERESOLVE` when the project had ExpressoTS Studio and only some of its packages moved: the optional peers between the adapter, `@expressots/studio-agent` and core refused 4.x, as did that of `@expressots/micro`. They accept it now. The adapter still needs core 5, and an adapter below 5 beside `@expressots/compat` 5 is still refused with `EXP4018`.

  To try a release candidate in such a project with npm, set every `@expressots/*` package to it and run `npm install --legacy-peer-deps` once: the installed `@expressots/studio-agent` 4 accepts 5.0.0 and none of its candidates. `expressots upgrade --write` of a candidate prints that command.

- 9bbc9ae: `expressots openapi` and the texts about `rateLimit()` say more exactly what they do:

  - In a v5 project `openapi` also stops when a route's path holds a secret from the environment, and the message shows the variable's name in its place. It knows more names: salts, seeds, signing names, `AUTH`, `BEARER` and names like `STRIPE_SK`. The README lists them.
  - `openapi` stops with the reason and the fix when `expressots.config.ts` does not load. It took such a project for v4 and installed Studio.
  - The README says that the document shows guards only, and that `x-guarded` does not say what a guard decides.
  - The warning of `rateLimit()`, the README and `llms.txt` say what to do where no client address is known: on Bun and Deno start the application with `serve()`, on Workers use the platform's own rate limiting.

- be8def2: **No cache keeps a 401 or 403 that the application's code throws.** A thrown 403, such as `new AppError("Not yours", 403)` after an ownership check in a service, is now answered with `Cache-Control: no-store`, as a guard's own refusal is. So is a thrown 401 where there is no `authenticate` to name a scheme, and the `HttpError` of an application made with `micro()`. A `Response` of your own keeps the headers you gave it, and no other status changes.
- 035cb79: v5 is no longer called a preview.

  - **core, compat:** `FrameworkErrorCodeInfo` has no `preview` field any more, and no entry of `frameworkErrorCodes` carries it: every code is stable. Code that read `preview` can drop it.
  - **core:** `llms.txt` lists every error code a v5 project can meet, with what to do about it.
  - **cli:** `expressots check --help` says "v5 project". The v5 starter's `docs/agents.md` has the same list of codes, and the first command in its `AGENTS.md` also works in a project without the sample's `src/audit`.
  - **micro, adapter-express, studio-agent:** the README files and a type's comment name `@expressots/core`, not `@expressots/core/next`.

## 5.0.0-rc.2

### Major Changes

- Release v5.0.0-rc.2

### Patch Changes

- a4bb7f5: On Node, a body that comes in many small pieces takes less memory in `request.text()`, `json()`, `arrayBuffer()`, `blob()`, `formData()` and `clone()`: about that of its bytes, as in `ctx.body()`, where each piece took about 220 bytes more. A handler that reads `request.body` as a stream gets what arrived together as one piece, and still gets it at once.
- 64f5cb2: A project installed on 4.6 moves to 5.0 with a plain `npm install`, with `node_modules` and the lock file in place. `npm install` stopped with `ERESOLVE` when the project had ExpressoTS Studio and only some of its packages moved: the optional peers between the adapter, `@expressots/studio-agent` and core refused 4.x, as did that of `@expressots/micro`. They accept it now. The adapter still needs core 5, and an adapter below 5 beside `@expressots/compat` 5 is still refused with `EXP4018`.

  To try a release candidate in such a project with npm, set every `@expressots/*` package to it and run `npm install --legacy-peer-deps` once: the installed `@expressots/studio-agent` 4 accepts 5.0.0 and none of its candidates. `expressots upgrade --write` of a candidate prints that command.

## 5.0.0-rc.1

### Major Changes

- 7a0bd5e: `@expressots/core` is v5, and v4's API is `@expressots/compat`.

  **A v4 application changes three lines in `package.json`, and its imports stay as they are:**

  ```diff
  -  "@expressots/core": "^4.6.0",
  -  "@expressots/adapter-express": "^4.6.0",
  -  "@expressots/shared": "^4.6.0",
  +  "@expressots/core": "npm:@expressots/compat@^5.0.0",
  +  "@expressots/adapter-express": "^5.0.0",
  +  "@expressots/shared": "^5.0.0",
  ```

  Set `@expressots/cli`, and `@expressots/studio` and `@expressots/studio-agent` where the project has them, to `^5.0.0` too.

  - **The first is forgotten:** the compiler names all three at `bootstrap`, `AppContainer`, `CreateModule` and `loadEnvSync`. With types unchecked, calling one or importing `@expressots/adapter-express` throws `EXP1012`. In an ES module Node stops at the name `EXP1012_core_is_not_v4`, and shows the fix beside it.
  - **The adapter stays at 4.x:** it brings a second copy of v4's core, and no package manager warns. `@OnEvent` handlers would be lost without a word, so the application does not start, and `expressots check` fails: `EXP4018`.

  Code that uses something 5.0.0 removed has to change too: `setEngine()` becomes `this.Middleware.render()`, and `SecurityContext`, which had no effect, goes. The notes of `@expressots/compat` 5.0.0 list what was removed.

  What changed in each package:

  - **core:** the root is what `@expressots/core/next` was, and `/next` stays as the same module. `createTestApp()` for v5 is in `/testing`. `/di`, `/render`, `/path-resolver` and the dependency on `reflect-metadata` are gone; `@expressots/micro` is the only dependency.
  - **compat:** has the API of `@expressots/core` 4.x without the exports and options that had no effect, and `/next` for v5 in the same project.
  - **adapter-express:** takes `@expressots/core` as a peer dependency. List it in your `package.json`.
  - **cli:** `expressots check` works with core 4.x, compat and v5, and reports `EXP4018` before it starts the application.
  - **All of them need Node.js 22 or newer.**

- e498faa: For those who used the v5 preview of 4.6: read `error.cause.code` where you read `error.code` of a provider's failed `bootstrap()` from `serve()`. Returning an error from a handler no longer compiles: throw it.

  - `serve()` rejects with EXP4003 when a provider's `bootstrap()` fails: `Db.bootstrap() failed: …`, with a fix. The error that `bootstrap()` threw is its `cause`.
  - A `bootstrap()` that waits for something nothing can settle no longer ends the process with 0 and no word: `serve()` names it and the process ends with 1.
  - `header()`, `body()` and `withBody()` on a test request say which name to use: `set(name, value)` or `send(value)`.

- 94d77f0: Requests are read, and answers named, more exactly. The first two points can break an application:

  - The method is taken as it is sent: `patch` is not `PATCH`. `fetch()` upper-cases `get`, `post`, `put`, `delete`, `head` and `options` itself.
  - `ctx.query` and a form's fields take any name as a plain name, also `constructor` and `__proto__`. The object has no prototype: write `"page" in query` or `Object.hasOwn(query, "page")`, not `query.hasOwnProperty("page")`. In a test, `toEqual` compares it with `{ page: "1" }`; `toStrictEqual` tells the two apart.
  - A malformed multipart body is answered with 400, not 500.
  - Bytes, a stream and a `Blob` without a type are sent as `application/octet-stream`. A `Blob` or `File` with a type keeps it; the README says how to send back a file someone uploaded.

- 709f6dd: - `micro().use(path, …)` refuses a path with a pattern, such as `"/admin/*"`, `"*"` or `"/api/:id"`, with `EXP4006`. The path is a plain prefix that covers itself and everything below it, and the error names the line to write: `use("/admin", …)`, or `use(…)` without a path for every request.
  - `serve()` and `toNodeHandler()` answer TRACE with 400 before the application sees it, with the light request too, as with `lightweight: false`.
- Release v5.0.0-rc.1
- 82c6505: For those who used the v5 preview of 4.6: `shutdown.timeout` now limits the whole stop, 8 seconds by default.

  Requests that never end leave time for `stop()`, and a `stop()` that hangs leaves time for the v4 application behind it, whose `serverShutdown()` also runs when a v4 provider hangs. The log names what did not finish. A second Ctrl+C ends the process at once; a repeated SIGTERM still loses no request. A stop on a signal no longer cuts off a large answer that a slow client is still reading, on Bun too.

- 340b14e: v5: more failures name their fix, and more mistakes stop the start.

  Refused at start, each with a code, `requestedBy`, `why` and `fix`:

  - Options `createModule()` and `serve()` do not have, and a `port`, `fallback`, application or options of the wrong kind. `toNodeHandler()` refuses `port`, `hostname`, `studio` and `shutdown`, and names `serve()`.
  - `guards`, `interceptors`, `middleware`, `body`, `params`, `query` or `headers` that is written but undefined: nearly always two files that import each other, and the text says so. The same for `inject()`, a module or an entry of a module.
  - `guards`, `interceptors` and `middleware` that are no list, entries without `check()` or `intercept()`, and a schema that is no Standard Schema.
  - A route that can never answer, because an earlier one with a parameter takes all its requests: list `/users/me` before `/users/:id` (EXP1009). For the same route twice: delete one or change its path. Only a route that nothing can reach is refused.
  - `@controller` and `@GET` without `()` or a path, `requireRoles()` without a role, a role `defineRoles()` does not have, `anyGuards()` of what is no guard, and `on()` or `@onEvent()` without an event or a handler.

  An error's own text is part of a 500 only when the environment is `development` or `test`.

  `serve({ shutdown: { timeout } })` with a wrong timeout throws EXP4006, no longer a `RangeError`. An instance as `authenticate` is EXP1007, no longer EXP1001. A misspelled option is answered with the list of options. An option that is refused, `maxBodySize` too, is told by its name and its kind.

  `expressots generate` puts a new v5 route in front of the one that would take its requests, `/users/me` before `/users/:id`. Where the modules come in the other order it writes nothing and names the change to `createApp()`.

  `expressots upgrade` blocks a route that v4 never reaches, because an earlier one takes all its requests (`shadowed-route`), and names both. It does not reorder routes.

- 7d63793: **A v5 application whose `NODE_ENV` is not set now runs as production**, on Node, Bun and Deno too, as it already did on Cloudflare Workers and AWS Lambda. If you run v5 without `NODE_ENV`, you see general error texts, JSON log lines and no development warnings, and Studio does not start by itself. To get the details back while you develop, set `NODE_ENV=development`, for example in `.env`.

  - Only a written `development` or `test`, in `NODE_ENV` or in the `environment` option, shows details. An empty `NODE_ENV` counts as not set.
  - Test runners that do not set `NODE_ENV`, such as `node --test` and `deno test`, see production's texts too, unless the test uses `createTestApp()`.
  - `expressots dev` sets `development` for a v5 project when `NODE_ENV` is not set, and `expressots check` goes on naming unguarded routes.
  - v4 applications (`@expressots/compat`, `@expressots/adapter-express`) keep their rule: not set is development.

### Minor Changes

- 13f48d9: On Node, `serve()` and `toNodeHandler()` serve every connection in turn. A client may send its next requests on an HTTP/1.1 connection before the first is answered: up to 64 of them now start in one turn of the event loop, the next in the turns after it, and the other connections are served in between. The answers come in order, as before, and the connection stays open. Many streamed answers at once on a connection also no longer make Node print `MaxListenersExceededWarning`.

### Patch Changes

- d340d5a: Documentation only. `emit(event, { defer: true })` starts the listeners at once, so what they do before their first real wait delays the response. `status` in `describe()` is what the route names, else 200, also where it answers 204 because its handler returns nothing. micro's README says which wrong `Content-Length` is a 500 and which one closes the connection.
- 0569e44: - A path written in plain letters, such as `/café`, `/a b` or `/menü/:id`, matches what a browser sends for it: in routes, `app.use(path)`, `globalPrefix`, and v5's controllers and `prefix`. The encoded form, `/caf%C3%A9`, works as before. `routes()`, `describe()`, `expressots inspect` and the OpenAPI document show the path as you wrote it.
  - v5 stops at start (EXP1009) when two routes differ only in how a letter is written, `/café` and `/caf%C3%A9`. Two that differ in the case of a letter outside A to Z are two paths.
  - A body over `maxBodySize` is answered with 413 also when a middleware holds an unread `request.clone()`.
- 9e383c7: A server started with `serve()` always ends when it is stopped on Node 24 and 26. Before, `process.exit()` could now and then hang there, because of a problem in Node itself (nodejs/node#64274).
- 54844f5: A connection holds a bounded amount of finished answers that wait to be sent, 16 MiB, and is closed beyond it: the server sends the answer under way first, of which a client that is still sending may not get all, and a warning says so once. This holds for `serve()`, `toNodeHandler()`, `AppExpress`, `micro()` and `createMicroAPI()` on Node.
- 4048177: Four corrections for `serve()` and `toNodeHandler()` on Node, with light requests and with full ones:

  - **Studio starts only where the application's environment is development.** That is the `environment` given to `micro()` or `createApp()`, else `NODE_ENV`; it was `NODE_ENV` alone. `studio: true` still starts it in any environment.
  - **A request's body that the handler leaves unread or cancels no longer holds up the connection.** Up to 256 KiB of it is read and dropped, and the next request on the connection is answered. With more left, the answer is sent, the connection is ended, and the client has time to read the answer while it still sends: a 413 arrives. A stream the handler began to read and neither finished nor cancelled can still be read after the answer; up to 256 KiB of its rest is kept meanwhile, and the next request is answered. With more left, that request still waits for the reader, so cancel a stream you need no more of.
  - A client that leaves before its body is there is no longer logged as an error. `requestLog()` shows such a request with status 400. What the handler throws is logged as before.
  - A link-local peer (`fe80::1%eth0`) is answered when `trustProxy` is a list. Its zone is left out where addresses are compared, and stays in `clientAddress`. A list entry with a zone still stops the start, and the message now says to leave the zone out.

- 9bbc9ae: `expressots openapi` and the texts about `rateLimit()` say more exactly what they do:

  - In a v5 project `openapi` also stops when a route's path holds a secret from the environment, and the message shows the variable's name in its place. It knows more names: salts, seeds, signing names, `AUTH`, `BEARER` and names like `STRIPE_SK`. The README lists them.
  - `openapi` stops with the reason and the fix when `expressots.config.ts` does not load. It took such a project for v4 and installed Studio.
  - The README says that the document shows guards only, and that `x-guarded` does not say what a guard decides.
  - The warning of `rateLimit()`, the README and `llms.txt` say what to do where no client address is known: on Bun and Deno start the application with `serve()`, on Workers use the platform's own rate limiting.

- be8def2: **No cache keeps a 401 or 403 that the application's code throws.** A thrown 403, such as `new AppError("Not yours", 403)` after an ownership check in a service, is now answered with `Cache-Control: no-store`, as a guard's own refusal is. So is a thrown 401 where there is no `authenticate` to name a scheme, and the `HttpError` of an application made with `micro()`. A `Response` of your own keeps the headers you gave it, and no other status changes.
- 035cb79: v5 is no longer called a preview.

  - **core, compat:** `FrameworkErrorCodeInfo` has no `preview` field any more, and no entry of `frameworkErrorCodes` carries it: every code is stable. Code that read `preview` can drop it.
  - **core:** `llms.txt` lists every error code a v5 project can meet, with what to do about it.
  - **cli:** `expressots check --help` says "v5 project". The v5 starter's `docs/agents.md` has the same list of codes, and the first command in its `AGENTS.md` also works in a project without the sample's `src/audit`.
  - **micro, adapter-express, studio-agent:** the README files and a type's comment name `@expressots/core`, not `@expressots/core/next`.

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

## 4.6.3

### Patch Changes

- Release v4.6.3
- 9b953ba: - `@expressots/micro`: on Node, `ctx.body()`, `request.text()` and `request.body` reject when the client closed the connection before the body was read, so that the code after them runs, and a body that comes in small pieces is kept without the runtime's buffers.
  - `@expressots/core`, v5 preview: in the answer to a failed validation, an error's `field` is cut to 200 characters and its `message` to 500.

## 4.6.2

### Patch Changes

- 392c524: Five corrections in how `serve()` and `toNodeHandler()` read requests and write answers on Node, with light requests and with full ones. The first two can change what your application answers:

  - **Routes and a `fallback` go by the same path.** A request whose `Host` is not a plain host with an optional port, or whose target is neither a path nor `http(s)://` with such a host, is a 400. A target that names its host (`GET http://host/orders`) reaches the fallback as `/orders`. A request without `Host`, as HTTP/1.0 allows, is still served.
  - **An answer has as many bytes as its `Content-Length` says.** One with more or fewer, or whose length is no number, is a 500 and logged; where part of it was sent already, the connection is closed. The length of a value's JSON or text is set for you, whatever middleware set. `return fetch(url)` leaves out `Content-Encoding` and `Content-Length` where `fetch()` has unpacked the body, and the headers of the other connection.
  - When the client leaves before the answer is there, its body is cancelled, so a file it is read from is closed.
  - The 500 for an answer that cannot be sent has `Cache-Control: no-store`, and none of the first answer's headers.
  - A body that comes in many small pieces takes little more memory than its bytes, where it took about 200 for each piece.

  With `lightweight: false` a request costs less server CPU: a value's text is written, and `ctx.body()` reads, without a stream between.

- fecc76a: Less server CPU per request on Node, with the same bytes sent:

  - `serve()` and `toNodeHandler()` give the socket a small answer's head and body in one piece instead of two: with the two changes below 6 to 8% less on Node 22. Newer versions of Node, 24.24 among them, do so themselves. A response whose `end` or `writeHead` was replaced, as compressing middleware does, still gets the body through `end(body)`.
  - One request header is read without building the object of all of them, on the versions of Node that leave it unbuilt (24.24 and 26 do).
  - A path parameter is decoded only when it holds a `%`, and the search for a route ends where no further literal segment is known. With the change above, a route with a parameter costs about 3% less on Node 24.24 and 5% less on Node 26.

- 090b7b8: v5 (`@expressots/core/next`) and micro: where a promise with its own `then` is taken, a rejection of the promise itself that its `then` does not hand on is no longer left unhandled.
- 090b7b8: A middleware and the handler set with `setErrorHandler()` may return a promise with its own `then`, as a route handler may: what counts is what that `then` gives. The same holds for `ctx.waitUntil()` on every runtime, and under `serve()` for `start()`, `stop()` and an async `fallback`. A synchronous middleware no longer waits for a promise.
- 8e9abd6: A handler may return a promise with its own `then`: the answer is what that `then` gives. And under `serve()`, `ctx.waitUntil()` takes such a promise, and waits for it before the application stops.
- Release v4.6.2
- c32d45c: Repeated code is written once, with the same answers.
- b2a06e1: Five corrections in the v5 preview (`@expressots/core/next`) and in `@expressots/micro`. The first two can change what your application answers:

  - **In production, only a message meant for the client is sent.** That is the message of an `HttpError`, an `AppError`, or an error with a status and `expose: true`, as `http-errors` sets it. Another error with a 4xx `status` or `statusCode`, such as one from an HTTP client, keeps its status, but its message, `details`, `errorCode` and `validationErrors` are no longer sent. It is now logged, as a 500 is. To send a message, throw an `HttpError` or an `AppError`.
  - **Every guard a route lists runs.** Only the same object or the same class, listed again, runs once. `describe()` lists them all. `requireAuth()` always gives the same guard, so repeating it still runs it once. An equal `requireRoles("admin")` on the application and on a route now runs twice.
  - **Several parameters in one path segment** are matched faster. What each parameter gets is the same as before.
  - **A deferred listener is handed to `waitUntil` with its own request**, and no longer again with every request after it. Listeners deferred by a handler that then throws, or by another deferred listener, are waited for too, and `app.stop()` waits for one deferred outside a request before it calls `shutdown()`. `EventEmitter.pending` is now a `Map`.
  - **A validation answer lists at most 100 errors**, for all parts of the request together. With more, `detail` says "More than 100 validation errors".

## 4.6.1

### Patch Changes

- eb2a4c3: A result with a `then` is awaited like a promise, whatever its class, so an application works with any library's promises, also where a tool has replaced the global `Promise` or `Response`. In v5 this holds for all that `@expressots/core/next` calls; in v4 for lifecycle hooks, log transports, event handlers, upload filters and the condition of `unless()`.
- eb2a4c3: A body that cannot be read, and an error thrown behind an interceptor, are always answered, also when the application awaits something else first. The promises of `ctx.body()`, of a request's own `json()` and its siblings under `serve()`, and of an interceptor's `next()` can be kept and awaited later. Return or await `next()`: an error of the handler is not seen otherwise.
- 5543f24: Starting and serving an application on Node:

  - `serve()` opens no port in a check run (`EXPRESSOTS_CHECK=1`). `expressots check` runs the `main.ts` of a project on v4 and v5, and one that calls `getRequestListener()` only under a condition opened the port and ran until the check's time was up. `serve()` now says that it started nothing and returns a server that does not listen, so the check ends at once.
  - SIGTERM and SIGINT are handled from before the application's `start()`, so a signal during a provider's `bootstrap()` no longer ends the process without `shutdown()`. `serve()` calls `stop()` at once, and has `shutdown.timeout` for everything: what still starts, the application's `stop()` and the `fallback`. It then ends the process as it does later. It opens no port after the signal. A second signal during the start ends the process at once.
  - With `serve(app, { fallback: await v4.getRequestListener() })`, Studio records the requests the v4 application answers too: no agent did. What any other fallback answers is still not recorded, as it may have an agent of its own.

- Release v4.6.1
- 5b17744: `serve()` on a signal while the application starts: `stop()` is called as soon as the signal comes, and one `shutdown.timeout` holds for all of it.

  - Before, `serve()` waited for `start()` for that time and then gave `stop()` as long again: 20 seconds with a `bootstrap()` that hangs, where `docker stop` waits 10. It now takes 10, or what you set.
  - A v5 application no longer runs the remaining `bootstrap()` calls after the signal: the one that runs ends, and what had started is stopped. That is no error, so the status is 0.
  - When the time is up, the log names what was too slow (`start()`, `stop()` or the `fallback`) and the status is 1. The `fallback`, a v4 application, is stopped in time also when a `bootstrap()` hangs.
  - The `stop()` of an application object of your own may now be called while its `start()` still runs.

- f921982: v5 preview: `app.stop()` stops what has started, all of it, and once.

  - It calls `shutdown()` only on providers the start got past: those whose `bootstrap()` finished, and those without one. Before, a provider whose `bootstrap()` had failed or never ran was shut down too. A `bootstrap()` that fails now has to close what it had opened itself.
  - A `shutdown()` that throws no longer keeps the providers after it from stopping. `stop()` goes on and then rejects with `shutdown() failed: Database, Cache.`, the first error as its `cause`.
  - Called during the start, it lets the `bootstrap()` that is running end, calls no other, and stops what had started. `start()` then rejects.
  - A second call runs no `shutdown()` again.
  - Before any start, it calls nothing, and the application does not start any more. `createTestApp()` starts every application it makes, so its cleanup closes what it did.

  A `bootstrap()` that hangs keeps `stop()` waiting too. After a signal, `serve()` then ends the process with status 1 when `shutdown.timeout` is up, and no `shutdown()` has run; before, all of them ran at that point, also of providers that had not started. Give a `bootstrap()` that can hang a time limit of its own.

- 140c754: A request on Node costs less of the server's time, with `micro()` and with `@expressots/core/next`. The API and an application's answers are as they were.

  - The URL is parsed only when the parser would change something in the target or the `Host`, or when code asks for more than `href`, `pathname` and `search`. Everything else goes through the parser as before, and a malformed one is still a 400.
  - `request.headers.get()` reads what Node parsed. A `Headers` is built for anything else, such as iterating over them.
  - Where the authenticator, the guards and the handler answer without a promise, the adapter writes the answer at once. `app.handler` still returns a promise.
  - A fetch function given to `toNodeHandler()` or `serve()` that throws, or returns no promise, no longer ends the process: a `Response` is sent, anything else is a 500.

- 7ff1cc4: A Worker on `@expressots/core/next` or `@expressots/micro` is smaller, and does less for each request once bundled. Three routes on the v5 API take 16.23 KiB gzip as Wrangler builds them (16.89 before) and 12.40 KiB minified (12.96 before); the same routes on `micro()` alone take 7.78 KiB (8.14 before). The API, the error codes with their `requestedBy`, `why` and `fix`, and the answers are as they were.

  - `describe()` now shows a guard or interceptor whose class has no name as `(anonymous)`, as it does for a provider. It was an empty string.

## 4.6.0

### Minor Changes

- e2347d2: In `micro()`, and so in `createApp()` from `@expressots/core/next`, an error is answered where it is thrown, and `next()` resolves with that response instead of rejecting. Middleware that sets a header or records a status after `await next()` now does so for a 401, 403, 404 and 500 too, not only for what a handler returned.

  - **Changed:** a `try` / `catch` around `next()` no longer sees an error. Read the response's status, or answer errors in `app.setErrorHandler()`.
  - `cors()` and `secureHeaders()` are now ordinary middleware with no hook of their own: list them first, so that they are around everything.
  - When `bootstrap()` fails, a v5 application's 503 goes through its middleware as well.

- 6a75a33: Logs for production, in `micro()` and in `createApp()` from `@expressots/core/next`.

  - **One line of JSON for each entry in production**, so a log collector keeps a stack together: unexpected errors, a failed `bootstrap()`, failed listeners and `waitUntil()` work, warnings, and the start and stop of `serve()`. The fields are `time`, `level`, `severity`, `message`, `error` (`name`, `message`, `stack`, `cause`), `method` and `path`. In development it is text, as before; its prefix is now `[expressots]` everywhere. An application that prints its own "Listening on" can do so in development only.
  - **`requestLog()`** from `@expressots/micro/middleware` writes a line for each answered request: method, path, status, duration and the client's address, which `requestLog({ clientAddress: false })` leaves out. Put it first in the list. It is off unless listed.
  - **A log line holds a request's method and path, without the query string.** A path cannot break a line or send control characters to a terminal.
  - **An error that cannot be read**, or whose `details` are not JSON, is answered with 500 and logged. It made the handler reject before.

- 5c4e39b: A body limit for one route, and `cookie()`, in `@expressots/core/next`.

  - **`maxBodySize` on a route**, `@POST("/avatar", { maxBodySize: 5 * 1024 * 1024 })` or in `defineController()`, replaces the application's limit, larger or smaller. Guards still run before the body is read, and a declared length over the limit is refused before a byte is. A value that is not a whole number of bytes above 0 stops the start with EXP4006. `describe()` lists it.
  - **`ctx.maxBodySize`** in `micro()` is the limit `ctx.body()` applies, and a middleware or handler can set it before the body is read. A body that a middleware read earlier is held to a smaller limit set later.
  - **The application's `maxBodySize` is checked too**, in `createApp()` and `micro()`: NaN, which `Number()` of an unset variable gives, a negative, a fractional or an infinite number stops the start with EXP4006. Before, NaN and negative numbers read bodies of any size. `0` still means no limit. On `ctx.maxBodySize` such a value is answered with 500, and the body is not read.
  - **`cookie(name, value, options?)`** returns the text of one `Set-Cookie` header: `HttpOnly`, `Secure`, `SameSite=Lax` and `Path=/` unless told otherwise, the value encoded so that `cookies` reads it back. What a browser would drop in silence is refused with its fix. It does not sign or encrypt. An application that does not import it carries none of it.

- 01dc34e: `@expressots/micro/middleware` is a new entry with `cors()` and `secureHeaders()`, for `micro()` and for `createApp()` in `@expressots/core/next`: `import { cors, secureHeaders } from "@expressots/micro/middleware"`. An application that does not import the entry carries none of it.

  - **`cors({ origin })`** answers preflight requests itself, with a fixed list of methods and headers and a `max-age` of 600 seconds. `origin` is required: `"*"` has to be written, and `credentials: true` needs named origins.
  - **`secureHeaders()`** sends `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: no-referrer` and `Cross-Origin-Resource-Policy: same-origin`. helmet's other headers, `Strict-Transport-Security` and `Content-Security-Policy` among them, are sent when given a value; `false` leaves one out.
  - Both cover errors, refusals and 404s, as any middleware does, and build their headers once, when they are called.
  - A wrong option stops the start with a new code, EXP4006, and its fix.

- 5381579: A rate limit and the client's address on Node, for `micro()` and for `createApp()` in `@expressots/core/next`.

  - **`rateLimit({ windowMs, max })`** from `@expressots/micro/node` answers a client past its limit with 429, `Retry-After` and `Cache-Control: no-store`, before guards and the handler run. It is 100 requests a minute when given nothing. Put it on the routes that need it: `app.post("/sign-in", rateLimit(), signIn)`, or `middleware: [rateLimit()]` on a v5 route. It counts in memory, in each process alone, with a ceiling on that memory; an IPv6 client is counted by its /64.
  - **`ctx.clientAddress`** is the socket's address, and `clientAddress(request)` gives it where there is only the request, as in a v5 handler or guard. It is `undefined` where the runtime gives none, as on Workers.
  - **`serve(app, { trustProxy })`**, also on `toNodeHandler()`, reads the address from `X-Forwarded-For` behind the number of proxies, or the addresses, you name. It is off by default: the header is ignored, and a request that has one is reported once in the log. A setting that would trust everyone stops the start with EXP4006.

- v5 preview, expressots upgrade and six security fixes for v4
- 42a62de: `serve(app, { fallback })` from `@expressots/micro/node` hands every request no route matches to a Node request listener, such as an Express application, instead of answering 404. A v4 application can then run behind a v5 one in one process, on one port, while its routes move over. `toNodeHandler()` takes the option too. Without it, nothing changes.

  - The fallback gets Node's own request and response, with the body unread. The application's middleware runs first and may answer; middleware that reads the body of a request it then lets through gets a 500 that says what to change.
  - The application keeps everything its routes match: any case, a trailing slash, encoded characters, HEAD where there is a GET route, and OPTIONS on a route's path. A target Express could read as another path (dot segments, a backslash, a raw `#`, two slashes at the end) is answered with the 404, so it cannot reach an old, perhaps unguarded, copy of a route that has moved.
  - A fallback that throws, or returns a promise that rejects, before it answers gets a 500 problem document, as a handler does.
  - With a fallback, Studio records the requests the application's routes answer.

  A matched route costs what it did (29 µs of CPU for a GET, 38 µs for a JSON POST), and handing a request over costs about 8 µs on top of Express's own 96 µs. The Worker bundle does not grow.

- cdc1059: `serve()` from `@expressots/micro/node` rejects with `EXP4001` when another process has the port. The message names the port and the fix, a free port through `PORT`, where Node's `EADDRINUSE` stack named neither. Code that compared `error.code` with `"EADDRINUSE"` compares it with `"EXP4001"` now; every other error of the start is unchanged.

  The EXP4001 row in `llms.txt` of `@expressots/core` says that `serve()` never takes the port over.

- e2347d2: **Changed:** `serve()` from `@expressots/micro/node` handles SIGTERM and SIGINT. The server stops accepting requests, finishes those in progress and the work they gave `waitUntil()`, for up to 10 seconds, then runs the application's `stop()`, which for a v5 application is every provider's `shutdown()`, and ends the process. Before, a signal ended the process at once and `shutdown()` never ran in a container.

  - The exit status is 0, or 1 when something was cut off, `stop()` failed, or it took longer than the same time again.
  - `serve(app, { shutdown: { timeout: 20_000 } })` changes the time. `serve(app, { shutdown: false })` leaves signals to you: pass it if your code already handles them, since `serve()` ends the process when it has finished.
  - `stop()` now also waits for `waitUntil()` work when you close the server yourself.

- a980a73: `serve()` from `@expressots/micro/node` starts an application that has a `start()` method before it listens, and stops one that has `stop()` after the server closes. If `start()` fails, `serve()` rejects and no port is opened; if the port cannot be taken, a started application is stopped again. This is what the v5 API in `@expressots/core/next` will use for providers' `bootstrap()` and `shutdown()`.

  `@expressots/core` now depends on `@expressots/micro`, which has no dependencies of its own, as the base of the v5 API. The test that keeps micro's problem documents equal to core's moved into core, so micro no longer depends on core in development.

- 07fa794: `serve(app, { fallback: await v4.getRequestListener() })` stops the v4 application behind it by itself, so its `shutdown()` and `serverShutdown()` hooks run without a line for them in `main.ts`.

  - It stops the v5 application first, then v4, also when the first fails, and once: on SIGTERM and SIGINT, when the server is closed, and when `serve()` fails to start. After a signal the exit status is 1 if either failed; a v4 provider whose `shutdown()` fails is only logged, as with `bootstrap()`. `shutdown.timeout` covers both together.
  - A `main.ts` that still has `stop: () => app.stop().finally(() => v4.stop())` works as before: v4's hooks run once.
  - In production a fallback that did not stop cleanly, or took too long, is one line of JSON. "The server stopped" is logged once both halves have stopped, and "The server did not start" after the fallback was stopped.
  - `AppExpress.stop(signal?)` hands the signal to the hooks, and `serve()` passes the one it stops on.
  - An Express application, or any `(req, res) => ...`, given as `fallback` is served as before and not stopped. `toNodeHandler()` stops nothing.
  - `serve()` with a port that is not one, such as `"abc"`, now stops the application it had started before it rejects.

- e2347d2: What a handler returns, in `micro()` and in `createApp()` from `@expressots/core/next`:

  - **Changed: a returned string is sent as `text/plain; charset=utf-8`**, not `text/html`: a string that quotes the request could run a script in a browser. To send HTML, return `new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } })`.
  - **A route's `status` holds for everything it returns but a `Response`**, which has its own. A string and an empty result ignored it: `status: 201` answered 200 and 204. Bytes, a `Blob` or a stream under a `status` were sent as JSON; they are now the body. With no `status`: 200, or 204 when nothing is returned.

  `expressots upgrade` reports a route that returns a string (`string-html`), and no longer reports `status-default` for a v4 `@Post` that returns a string or nothing, whose 201 now carries over. `expressots new --target cloudflare` describes strings as text in its `AGENTS.md`.

- b7d3d07: ExpressoTS Studio draws its map of a v5 application from the application's own data. `serve()` from `@expressots/micro/node` hands an application's `describe()` to the Studio agent when it has one, as an application from `createApp()` in `@expressots/core/next` does. The agent's new `appDescription` option then gives Studio the routes with their controller, handler, guards and interceptors, and the architecture map: controllers, providers, modules, who needs whom, and the guards and interceptors as nodes. For a v5 application this is exact where reading the source would have to guess.

### Patch Changes

- 3b6d541: On Bun, a signal to an idle `serve()` no longer prints that it finishes the requests in progress. Node does not change.
- 3b6d541: On Deno, `fetch(request)` with the request a handler was given under `serve()` fails with an error that names the fix, `request.clone()`, as on Node.
- 7114459: The ESM files are published without comments, except the marks that bundlers and other tools read (`@__PURE__`, licence notices and the like). A v5 Worker that is not minified is 0.35 KiB smaller (gzip); a minified one is the same. The declarations keep their JSDoc, and the CommonJS files are unchanged.
- c52f152: The README says what is tested on Bun 1.5.0 and Deno 2.9.9: micro's behaviour and middleware suites, and `serve()` from `@expressots/micro/node`, with the differences found. No code changed.
- 72db5e7: On Node, middleware that reads or sets response headers no longer makes the adapter build a Fetch `Response`: `response.headers` of a handler's plain value has its own `get`, `has`, `set`, `append`, `delete` and `getSetCookie`. A route with one middleware setting one header went from 46 to 27 µs of CPU per request on Node 24, and one setting five from 51 to 30 µs.

  The object passes for `Headers` and behaves as it does: the same names and values are refused, each cookie stays its own `Set-Cookie`, and one kept in a variable stays live. Iteration, `clone()` and anything else still build the real object. Such an answer is now sent with a `Content-Length`, always the body's own, instead of chunked.

- 85f4feb: The Node adapter does two to three times less work per request: 66 → 28 µs of CPU for a GET and 96 → 38 µs for a JSON POST, measured on one core, against 24/34 µs for Fastify 5.12 and 24/38 µs for Hono on node-server.

  Handlers get a light request that builds a full Fetch `Request` only when code needs one, and a value a handler returns is written without building a `Response`, now with a `Content-Length`. `ctx.body()` reads the body straight from the socket and decodes text from Node's buffers. `globalThis.Request` is replaced once with a subclass that accepts the light request, so `new Request(request)` and `instanceof Request` work as before. Node's `fetch()` does not take the light request as it is: pass `request.clone()`, or `new Request(url, request)`; in development the error says so. `serve(app, { lightweight: false })` keeps a full `Request` per request and changes no global.

  Routing no longer tests every route in turn: routes are indexed by the literal segments their paths start with, so a request tries only the few that can match, keeping the order and rules routes have always matched by. With 300 routes, a route matched late went from 64–71 µs to 27–31 µs per request on Node, in line with Fastify and Hono. This applies on every runtime.

- e2347d2: `createApp()` from `@expressots/core/next` and `micro()` decide the environment by one rule: `environment` when given, else `NODE_ENV`, else production on AWS Lambda and Cloudflare Workers and development elsewhere. `createApp()` took an unset `NODE_ENV` for development on both.

  A v5 application whose `bootstrap()` failed answered 503 with the error's message, which may quote a connection string, on a Lambda function with no `NODE_ENV`. It now sends the message only when `environment` or `NODE_ENV` says `"development"`; the log has the error everywhere.

- 5eb013c: ExpressoTS Studio and `expressots inspect` see `@expressots/micro` applications. Until now they read only applications built with adapter-express: a micro app showed no routes and recorded nothing.

  `expressots inspect` and Studio's map read the routes and middleware of a `micro()` imported from `@expressots/micro`, as they do for adapter-express's. With `@expressots/studio-agent` installed, `serve()` from `@expressots/micro/node` starts the Studio agent in development, as adapter-express does: Studio lists the routes from `app.routes()`, and records each request and response with secrets redacted. `serve(app, { studio: true })` starts it in any environment; `{ studio: false }` or `EXPRESSOTS_STUDIO=false` turns it off. An agent that is installed but fails to load is reported, not passed over in silence.

  The agent records through `agent.wrapFetch(handler)`, which sees only the `Request` and the `Response`, so it works on any server. A response micro builds from a plain value is read without becoming a Fetch `Response`, and a stream such as server-sent events is never held up. Routes from a fetch-native app are given with the new `appRoutes` option.

## 4.5.2

### Patch Changes

- ExpressoTS 4.5.2 fixes two things: console.error(err) in an application class prints the error and its stack again instead of {} (most visible in production with Express 5.3.0), and a validation error now names a key the schema doesn't allow in its field.

## 4.5.1

### Patch Changes

- 2085a99: An application on AWS Lambda with no `NODE_ENV` answers errors as production: no unexpected error's message, and no close routes in a 404. Lambda does not set `NODE_ENV`, and `@expressots/micro` treated an unset one as development there, where `isProductionEnvironment()` in core already treats it as production since 4.5.0. The two now follow the same rule. `NODE_ENV=development` keeps the details in a local run.
- `@expressots/micro` on AWS Lambda without `NODE_ENV` now answers errors as production, with no error messages or nearby routes leaked, matching core; and `cloudflareBindings<Env>()` in adapter-express accepts optional bindings under `strictNullChecks`.

## 4.5.0

### Minor Changes

- 495de6e: A new package, `@expressots/micro`: the fetch-native runtime of RFC #947. A handler takes a Fetch `Request` and returns a `Response` or a value, so one application runs on Node, Cloudflare Workers, Vercel Edge, Deno and Bun. It imports nothing from Node outside `@expressots/micro/node`, and a Worker built with it needs no `nodejs_compat` flag: 5.75 KiB gzip, where `micro()` on Express is 202 KiB.

  - Routes match as Express matches them, `:name` and `*name` included, and `app.routes()` lists them.
  - Middleware runs in the order it was added among the routes, and answers by returning a value or lets the request go on with `next()`.
  - Errors are problem documents with the framework's codes: `EXP2003` with the closest routes for a path that matches none, `EXP2002` for an unexpected error, whose message is sent outside production only.
  - Request and response bodies stream, every `Set-Cookie` header is kept, a binary body arrives byte for byte, and a repeated query key keeps all its values.
  - `serve(app)` and `toNodeHandler(app)` from `@expressots/micro/node` run an application on Node.

  Nothing changes for `micro()` in `@expressots/adapter-express`; moving it onto this runtime is a later step of the RFC.

- 9a79c9f: Cloudflare Workers on the fetch-native runtime, step 2 of RFC #947.

  - `@expressots/micro/cloudflare`: typed tokens for KV, D1, R2 and Queue bindings, `cloudflareBindings<Env>()`, resolved per request with `servicesOf(ctx.env)`. The same tokens as `cloudflareBindings()` in `@expressots/adapter-express`, and an optional binding (`CACHE?: KVNamespace`) is accepted under `strictNullChecks`.
  - `ctx.body()` reads at most 1 MiB, as the Cloudflare adapter does, and answers a larger body with 413: from its declared length before a byte is read, and as it streams when it declares none. `micro({ maxBodySize })` changes the limit.

  The adapter's bindings acceptance suite, unchanged, passes inside workerd against a Worker built this way, with no `nodejs_compat` flag. `cloudflareAdapter` and the Cloudflare scaffold are unchanged.

- 4.5.0: a new fetch-native runtime, `@expressots/micro`, with typed Cloudflare bindings and a Node adapter. New Cloudflare Workers are built on it at 6 KiB, against about 202 KiB, with no `nodejs_compat`. Workers and Lambda with no `NODE_ENV` no longer send error details to clients. Existing applications are otherwise unchanged.
