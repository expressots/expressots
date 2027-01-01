# @expressots/adapter-express

## 5.1.0

### Minor Changes

- Release v5.1.0

### Patch Changes

- Updated dependencies
  - @expressots/shared@5.1.0

## 5.0.1

### Patch Changes

- fcb8657: - `ServiceProxy`: each `Set-Cookie` header of the service reaches the caller. Only the last one did.
  - `ServiceProxy`: an image, a PDF, a zip and text in another charset than UTF-8 arrive byte for byte, with the service's `Content-Type`. They were decoded as UTF-8 text, which damaged them. The answer to `HEAD` has the service's type and length.
  - `ServiceProxy` and `ServiceClient`: `timeout` also ends an answer that stops in the middle: when nothing more has arrived for `timeout` ms, the proxy answers 504 and the client throws "Request timeout". It is retried and counted as no answer in time. A long answer that keeps coming is not cut.
  - `ServiceClient`: the path of a call has no `..` segment; one that has is refused with an error that names the fix. Write such a path out.
  - A route with more than one upload handler, such as two `@FileUpload()`, is named in a warning at the start, with the fix. The body of a request is read once, so such a route refuses every form.
- b633f15: - A promise that rejects with `"route"` or `"router"` is an error now for a middleware given as an instance or a `BaseMiddleware`, like any other value: on a route, a controller, a path and the application. It counted as "go on". `next("route")` stays what it is in Express, and so does a plain function.
  - An error of a middleware in `when()`, `unless()`, `combine()` or `sequence()` that comes after the request has gone on is in the log now. It was dropped.
- b18cb06: - `@StreamResponse()`: a stream or an async iterator that the handler returns is refused with an error (`EXP2002`) that names the fix, unless content negotiation gives it to a formatter of your own. An iterator was answered with 200 and `{}`. Write it in the handler: `await pipeline(Readable.from(rows), res.type("text/plain"))`. Any other value is sent as before.
  - An upload handler of the whole application beside a `@FileUpload()` on a route is named in a warning at the start, with the routes and the fix. The body of a request is read once, so such a route refuses every form.
  - `micro()`: `setErrorHandler({})`, or an object without `problemJson`, sets nothing, and a warning at the start says so with the fix. Errors are answered as before.
- f0cad4b: - A handler that calls `res.render()` and returns without waiting is answered with the view. Before, a GET got a 404, and the late view then ended the process.
  - An error of that view (a missing file, a template that throws) reaches the error handler of the application once and is answered with 500. So does an error of a view of `@Render()`.
  - A view that comes after the request was answered is not sent, and logged as a warning. It no longer ends the process.
  - `@Render()` leaves alone an answer that the handler has sent itself, such as a redirect.
  - `res.render()` with a callback of your own is unchanged.
- Release v5.0.1
- 621d7db: `req.ip`, `req.ips`, `req.protocol` and `req.secure` work behind `awsLambdaAdapter` and `cloudflareAdapter`, and so does `ServiceProxy`. They ended in a 500, or a 502 from the proxy, and so did `req.hostname` on a request with `X-Forwarded-Host`.

  - On Lambda the address is `requestContext.identity.sourceIp` of the event. Behind an Application Load Balancer, which names no address there, `req.ip` is `undefined`. The protocol is `https` behind API Gateway and the listener's behind a load balancer.
  - On Cloudflare the address is the header `cf-connecting-ip`, and the protocol that of the request's URL.
  - `x-forwarded-for` counts only with Express's `trust proxy`, as on a server.
  - `req.socket` has `remoteAddress` and `encrypted` there. It is no stream.

  On Lambda `req.headers` has every name in lower case, as on a server. API Gateway's REST API hands the names on as the caller wrote them, so `req.get("authorization")`, `req.headers.cookie` and `req.hostname` were `undefined` there, and `ServiceProxy` left such headers out.

  - The caller's spelling, such as `req.headers.Authorization`, still reads and writes the same value. It is not enumerable: `Object.keys()` and copies have the lower-case name only, and deleting a header takes the lower-case name.
  - A name in two spellings counts as a repeated header, as in Node: the first `Authorization`, `Host` or `Content-Type`, cookies joined with `; `, most others with `, `.
  - A JSON body is parsed whatever the spelling of `Content-Type`.

  `express.json()`, `express.raw()`, `express.text()` and `express.urlencoded()` inside a router keep the body that the adapter has parsed, on Lambda and on Cloudflare. A request with `content-length` or `transfer-encoding` got no answer there. One of them on the application itself is still refused at startup, with the same message as before.

- 173805d: - The index file of `this.Middleware.static({ spa: true })` comes after the routes of the controllers, and only below its `prefix`. It answered every request that no file matched. Middleware that is added after `static()` now runs for the page too.
  - A handler's parameter without a decorator is no longer validated beside one whose schema is named, as in `create(@validatedBody(UserDto) user, request: SomeClass)`. It answered 400 when its class has rules, and gets what Express gives it again. A parameter that relied on being the body needs `@body()`.
- Updated dependencies [e2bdcd1]
- Updated dependencies
  - @expressots/shared@5.0.1

## 5.0.0

### Major Changes

- 038d621: With `addValidation()`, a typed parameter beside one that names a schema, as `dto` in `@validatedQuery(QueryDto) query, @body() dto: CreateDto`, is treated as it is when it stands alone. 4.6.4 checks its value and hands it over as it arrived. What changes for a running application:

  - The parameter reaches the handler as its class made it: an instance of the class, with the values converted to the declared types, so `?limit=10` is the number `10`. Fields with `@Exclude()` are left out, and `@Expose()` and `@Transform()` apply.
  - `defaultOptions` count for it. With `stripUnknown`, a field without `@Expose()` is left out, and a required one then gets 400. With `group`, a class without a rule in that group gets 400.
  - A body that was not sent gets 400, also where each field of the class is optional.
  - Rules of class-validator need `class-transformer`. Without it the start is refused with `EXP3002`, where 4.6.4 logs a warning: install it.

  With `autoDetection: false` no type is read, and such a parameter arrives unchecked, as it was sent.

- d8f6a75: A page of another website can no longer read the answers of a v4 application until the application names that website. `security()` without `cors`, `cors` without `origin`, and the presets `standard`, `api`, `minimal`, `web`, `spa` and `graphql` accepted every origin; now they accept none. If a browser application on another origin stops working after the update, name it:

  ```ts
  this.Middleware.security({ cors: { origin: ["https://app.example.com"] } });
  this.Middleware.applyPreset("api", {
    security: { cors: { origin: ["https://app.example.com"] } },
  });
  ```

  - One warning at the start, EXP4021, says so in every environment, with the setting to write. `cors: false` ends it.
  - EXP4021 is also logged for a `cors.origin` that is `undefined`, `null` or an empty string, as `process.env.ALLOWED_ORIGIN` gives when it is not set. That refused every other website before too, without a word.
  - What an application writes itself is as before: `cors: true`, `origin: "*"` or `true`, a list, a pattern, a function, `false`. The presets `relaxed` and `development` still accept every origin.
  - Pages of the application's own origin, and callers that send no `Origin` header, get the same answers as before.
  - `middlewareResolver("cors")` without an `origin` allows none either.
  - The fix of EXP4005 no longer says that the overrides of a preset drop its rate limit: since 5.0 they do not.

- 752cb89: A v4 application that asks for something it would not get is now told so at the start. A class with a custom scope refuses the start, or the load of a lazy module (EXP4013), as does a class that extends `GuardCache` and overrides a method (EXP4019). `SecurityContext`, `ISecurityContext`, `PermissionPreloaderMiddleware`, `defaultAuthorizationConfig` and the options `enableCaching`, `enablePreloading`, `scopeExtractors` and `defaultGuardPriority`, which had no effect, are removed. A subclass of `PermissionGuard` in the container asks the principal, as every other guard does.

  `ValidateDTO()` and a route validated by a class with rules refuse the start (EXP3002) when class-validator or class-transformer is not installed.

  In production an error answer carries the text of an error only when it is meant for the client: an `AppError`, or an error with `expose: true`. Any other error gets the general text, and the log has the whole error. This also holds for `details`, `errorCode`, `validationErrors` and for an error that a validator throws or that a `fileFilter` of `@FileUpload()` calls back with, and `showStackTrace` then shows the calls without the message. The 4xx status of such an error stays with `problemJson` and without an error handler; `setErrorHandler()` alone answers 500, as before. `setErrorHandler()` without `problemJson` now logs what it answers with a 5xx. With `problemJson`, the refusals of uploads, of formats and of `ValidateDTO()` no longer repeat the members of 4.x's own answer.

  A class whose constructor would get its arguments in the wrong places refuses the start (EXP1002): one with its own `@unmanaged()` before a parameter that the container fills, or with undecorated parameters below a base class that has `@unmanaged()`.

  The test helpers do what they are asked or say that they cannot. `cleanup()` and `close()` of `createTestApp()` run the providers' `shutdown()` and `serverShutdown()` by default (`shutdown: false` turns it off), and put back all of `process.env`. A mock without a value (EXP4015) and an SQL `UPDATE` in the test database (EXP4006) throw, an application without a container is refused with EXP1014, and a snapshot that does not exist fails when `CI` is set. Options without effect and `verifyAllMocks()` are deprecated.

- 3e014b1: How a v4 application starts, stops and protects itself.

  **Start**

  - The providers' `bootstrap()` runs before the port opens, and `postServerInitialization()` after, so no request meets a provider that is not ready. A provider that calls the application's own address in `bootstrap()` has to do that in `postServerInitialization()`.
  - A start that fails in `postServerInitialization()` closes the port. A `bootstrap()` that never settles under `getRequestListener()` ends the process with status 1 and names the provider.
  - `bootstrap()` logs environment errors (EXP4008). `listen()` alone follows `NODE_ENV=test`.

  **Stop**

  - SIGTERM and SIGINT finish the running requests, then run the shutdown hooks: 10 seconds together, or `bootstrap(App, { port, shutdown: { timeout: 30_000 } })`. Requests have 8 of the 10, so a request or a provider that hangs does not keep `serverShutdown()` from running, behind v5's `serve()` neither.
  - A second signal ends the process at once.

  **Production**

  - An error nobody handled answers a problem document, not Express's HTML page. `setErrorHandler()` still wins.
  - The banner and all log lines are JSON. `EXPRESSOTS_LOG=text` gives text.

  **Interceptors**

  - `@Interceptor({ priority })` always counts, unless the instance has a `priority` of its own, and the lowest number runs first. The order on a route with several interceptors can change.
  - A route that names an interceptor that cannot run stops the start (EXP4017).
  - On a route with a guard, `next.handle()` now settles when the guards and the handler are done, as it did on other routes. So `TimeoutInterceptor` answers 408 there too, and measured times are real. A header set after `next.handle()` is too late.
  - An error after an interceptor has answered, such as a guard's refusal after a 408, no longer closes the keep-alive connection.

  **Protections**

  - `security` in the overrides of `applyPreset()` is merged with the preset's. EXP4010 is no longer raised.
  - `security()` also looks for `helmet`, `cors` and `express-rate-limit` from the entry file.

  **Removed, as announced:** `setEngine()` (use `this.Middleware.render()`), the `AppFactory` tombstone, `logSlowCalls`, `logAllCalls` and `builtIn.timeout.defaultTimeout`, which had no effect.

  `initializePathResolution()` says when it has no effect, in an ES module application, and gives the `imports` for `package.json`.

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

### Patch Changes

- 1efeb9b: The fix of `EXP1012` works with npm too. In a v4 project that has `@expressots/core` 5 installed, a plain `npm install` keeps it after `package.json` names `npm:@expressots/compat@^5.0.0`, because npm compares versions only. The error, the compiler's message, `expressots check` and `expressots upgrade` now give npm's command beside the line: `npm install @expressots/core@npm:@expressots/compat@5`. For pnpm, Yarn and Bun the line and an install are enough, as before. Where `package.json` and the installed core differ, `expressots upgrade` names core in the install command for the same reason.

  The CLI's README no longer promises that every registry token stays out of an image: keep the whole secret in a variable, and none in a comment.

- Release v5.0.0
- 752cb89: An application that exports its `micro()` compiles with `declaration: true` under pnpm. Its type names `MicroRequest`, which this package exports, and no longer a package below `@types/express` (TS2742).
- 9e383c7: An application always ends when it is stopped on Node 24 and 26. Before, `process.exit()` could now and then hang there, because of a problem in Node itself (nodejs/node#64274).
- 8375e4c: One connection can no longer take up the whole server. When a client sends its next requests before the first is answered, `AppExpress`, `micro()` and `createMicroAPI()` start at most 64 of them in a turn of the event loop and the rest in the turns after it, between which the other connections are served. All are answered, in order, and there is nothing to set. Behind `serve()` of `@expressots/micro/node`, a v4 application leaves this to `serve()`.
- 89e9e0e: Content negotiation. An application can break where a formatter throws, and in its types where it passes one of the two removed options:

  - `@XmlOptions`, `@CsvOptions` and `@YamlOptions` now shape the answer of their route, and `formatDefaults` that of each route. The options of a route win.
  - `@CsvOptions({ fields })` now limits the columns of the CSV. It is no protection: the same route sends all fields as JSON.
  - An answer as YAML has every value: lists under a key, lists of objects, lists of lists, and strings of several lines. Strings and keys that YAML would read as something else are in quotes. A Date and other values with `toJSON()` are written as in JSON, and `undefined` is left out.
  - When a formatter or a `transform` throws, the answer is the usual 500, and the cause is in the log. It was the data as JSON.
  - `prettyPrint` indents XML without a change to its values.
  - The options `attributeMap` (XML) and `lineWidth` (YAML) are no longer in the types. They never had an effect. An application that still passes them starts as before; in TypeScript, remove them.

  `micro()` with `setErrorHandler({ problemJson: true })` logs each refused request as one warning.

- bab6f17: `setErrorHandler()` without `problemJson` answers a body that is broken with 400 and one that is too large with 413, where 4.x answered 500. So does any request that middleware refused, which is a 4xx error with `expose: true`, and a path that cannot be decoded: `{ "code": 413, "error": "The request body is too large. Send a smaller body, or split it over several requests." }`. With `enableExceptionFilters` it is a problem document with the same status. Any other error is answered with 500, as before.

  What the body parser refuses is answered with a fixed text that names the fix, and nothing else of the error, with and without `problemJson`, with exception filters and without an error handler. That includes whatever is thrown in the parser's `verify` option, also an error made with `http-errors`, and a body that cannot be decompressed. The status stays. A client that compares the text, such as `request entity too large`, has to compare the status instead. To choose the answer, throw an `AppError` in `verify`: only that keeps its message, `errorCode` and `details`. Outside the parser, an error made with `http-errors` keeps its message as before.

  Each refused request is one line in the log, a warning without a stack: `Refused POST /orders with 403: entity.verify.failed: No signature`. For a body that cannot be parsed, production logs only `entity.parse.failed`, as the parser's message quotes a piece of the body.

- 54844f5: `ServiceProxy` describes its connection to the caller itself. The headers with which a service describes its own connection are no longer copied to the answer: `Connection` and the headers it names, `Keep-Alive`, `Proxy-Authenticate`, `Proxy-Connection`, `TE`, `Trailer` and `Upgrade`, as `Transfer-Encoding` was not before. The answers of a service that sends trailers arrive, without the trailers, and the caller's connection stays open for its next request whatever the service does with its own.
- ac5921f: The error of an async middleware given as an instance is answered now, like that of a function or a class: `@Get("/", new Audit())`, on a controller, in `when()`, `unless()`, `combine()` and `sequence()`, and for a `BaseMiddleware`. A promise that rejects without an error, there and in `validateBody()`, is answered with 500 too, and a class may return the promise of any library.
- 54844f5: A connection holds a bounded amount of finished answers that wait to be sent, 16 MiB, and is closed beyond it: the server sends the answer under way first, of which a client that is still sending may not get all, and a warning says so once. This holds for `serve()`, `toNodeHandler()`, `AppExpress`, `micro()` and `createMicroAPI()` on Node.
- 64f5cb2: A project installed on 4.6 moves to 5.0 with a plain `npm install`, with `node_modules` and the lock file in place. `npm install` stopped with `ERESOLVE` when the project had ExpressoTS Studio and only some of its packages moved: the optional peers between the adapter, `@expressots/studio-agent` and core refused 4.x, as did that of `@expressots/micro`. They accept it now. The adapter still needs core 5, and an adapter below 5 beside `@expressots/compat` 5 is still refused with `EXP4018`.

  To try a release candidate in such a project with npm, set every `@expressots/*` package to it and run `npm install --legacy-peer-deps` once: the installed `@expressots/studio-agent` 4 accepts 5.0.0 and none of its candidates. `expressots upgrade --write` of a candidate prints that command.

- bd602ff: The answer to a request body that cannot be read (broken JSON, too large, an unknown charset or encoding) carries the headers of `helmet` and `cors`, as the application's other answers do. It had neither where the parsers come first: with every preset that has `security`, with `parse()` before `security()`, with `add(express.json())` before `add(helmet())`, and in `micro()`. A page on an allowed origin can now read the `400`, `413` or `415`, and `X-Powered-By` is gone from it where `helmet` removes it.

  This works with `helmet` 6 to 9. Nothing has to change in an application, and its middleware runs in the same order. In these cases `helmet` and `cors` still count only from where they stand, so register them before the parsers:

  - inside `addConditional()` or a middleware of your own;
  - when you call `helmet()` or `cors()` yourself and a bundler has put the package into your own file, or the package is found neither from the working directory nor from the script that was started.

  `helmet` 9 returns a function without a name. The view of the middleware pipeline and Studio now show it as `helmetMiddleware`, in the category `security`, as they show earlier versions. `getRecommendations()` no longer says that security headers are missing in production when you added `helmet()` yourself.

- 035cb79: v5 is no longer called a preview.

  - **core, compat:** `FrameworkErrorCodeInfo` has no `preview` field any more, and no entry of `frameworkErrorCodes` carries it: every code is stable. Code that read `preview` can drop it.
  - **core:** `llms.txt` lists every error code a v5 project can meet, with what to do about it.
  - **cli:** `expressots check --help` says "v5 project". The v5 starter's `docs/agents.md` has the same list of codes, and the first command in its `AGENTS.md` also works in a project without the sample's `src/audit`.
  - **micro, adapter-express, studio-agent:** the README files and a type's comment name `@expressots/core`, not `@expressots/core/next`.

- Updated dependencies
- Updated dependencies [3e014b1]
- Updated dependencies [7bcb713]
  - @expressots/shared@5.0.0

## 5.0.0-rc.2

### Major Changes

- Release v5.0.0-rc.2

### Patch Changes

- ac5921f: The error of an async middleware given as an instance is answered now, like that of a function or a class: `@Get("/", new Audit())`, on a controller, in `when()`, `unless()`, `combine()` and `sequence()`, and for a `BaseMiddleware`. A promise that rejects without an error, there and in `validateBody()`, is answered with 500 too, and a class may return the promise of any library.
- 64f5cb2: A project installed on 4.6 moves to 5.0 with a plain `npm install`, with `node_modules` and the lock file in place. `npm install` stopped with `ERESOLVE` when the project had ExpressoTS Studio and only some of its packages moved: the optional peers between the adapter, `@expressots/studio-agent` and core refused 4.x, as did that of `@expressots/micro`. They accept it now. The adapter still needs core 5, and an adapter below 5 beside `@expressots/compat` 5 is still refused with `EXP4018`.

  To try a release candidate in such a project with npm, set every `@expressots/*` package to it and run `npm install --legacy-peer-deps` once: the installed `@expressots/studio-agent` 4 accepts 5.0.0 and none of its candidates. `expressots upgrade --write` of a candidate prints that command.

- Updated dependencies
  - @expressots/shared@5.0.0-rc.2

## 5.0.0-rc.1

### Major Changes

- 038d621: With `addValidation()`, a typed parameter beside one that names a schema, as `dto` in `@validatedQuery(QueryDto) query, @body() dto: CreateDto`, is treated as it is when it stands alone. 4.6.4 checks its value and hands it over as it arrived. What changes for a running application:

  - The parameter reaches the handler as its class made it: an instance of the class, with the values converted to the declared types, so `?limit=10` is the number `10`. Fields with `@Exclude()` are left out, and `@Expose()` and `@Transform()` apply.
  - `defaultOptions` count for it. With `stripUnknown`, a field without `@Expose()` is left out, and a required one then gets 400. With `group`, a class without a rule in that group gets 400.
  - A body that was not sent gets 400, also where each field of the class is optional.
  - Rules of class-validator need `class-transformer`. Without it the start is refused with `EXP3002`, where 4.6.4 logs a warning: install it.

  With `autoDetection: false` no type is read, and such a parameter arrives unchecked, as it was sent.

- d8f6a75: A page of another website can no longer read the answers of a v4 application until the application names that website. `security()` without `cors`, `cors` without `origin`, and the presets `standard`, `api`, `minimal`, `web`, `spa` and `graphql` accepted every origin; now they accept none. If a browser application on another origin stops working after the update, name it:

  ```ts
  this.Middleware.security({ cors: { origin: ["https://app.example.com"] } });
  this.Middleware.applyPreset("api", {
    security: { cors: { origin: ["https://app.example.com"] } },
  });
  ```

  - One warning at the start, EXP4021, says so in every environment, with the setting to write. `cors: false` ends it.
  - EXP4021 is also logged for a `cors.origin` that is `undefined`, `null` or an empty string, as `process.env.ALLOWED_ORIGIN` gives when it is not set. That refused every other website before too, without a word.
  - What an application writes itself is as before: `cors: true`, `origin: "*"` or `true`, a list, a pattern, a function, `false`. The presets `relaxed` and `development` still accept every origin.
  - Pages of the application's own origin, and callers that send no `Origin` header, get the same answers as before.
  - `middlewareResolver("cors")` without an `origin` allows none either.
  - The fix of EXP4005 no longer says that the overrides of a preset drop its rate limit: since 5.0 they do not.

- 752cb89: A v4 application that asks for something it would not get is now told so at the start. A class with a custom scope refuses the start, or the load of a lazy module (EXP4013), as does a class that extends `GuardCache` and overrides a method (EXP4019). `SecurityContext`, `ISecurityContext`, `PermissionPreloaderMiddleware`, `defaultAuthorizationConfig` and the options `enableCaching`, `enablePreloading`, `scopeExtractors` and `defaultGuardPriority`, which had no effect, are removed. A subclass of `PermissionGuard` in the container asks the principal, as every other guard does.

  `ValidateDTO()` and a route validated by a class with rules refuse the start (EXP3002) when class-validator or class-transformer is not installed.

  In production an error answer carries the text of an error only when it is meant for the client: an `AppError`, or an error with `expose: true`. Any other error gets the general text, and the log has the whole error. This also holds for `details`, `errorCode`, `validationErrors` and for an error that a validator throws or that a `fileFilter` of `@FileUpload()` calls back with, and `showStackTrace` then shows the calls without the message. The 4xx status of such an error stays with `problemJson` and without an error handler; `setErrorHandler()` alone answers 500, as before. `setErrorHandler()` without `problemJson` now logs what it answers with a 5xx. With `problemJson`, the refusals of uploads, of formats and of `ValidateDTO()` no longer repeat the members of 4.x's own answer.

  A class whose constructor would get its arguments in the wrong places refuses the start (EXP1002): one with its own `@unmanaged()` before a parameter that the container fills, or with undecorated parameters below a base class that has `@unmanaged()`.

  The test helpers do what they are asked or say that they cannot. `cleanup()` and `close()` of `createTestApp()` run the providers' `shutdown()` and `serverShutdown()` by default (`shutdown: false` turns it off), and put back all of `process.env`. A mock without a value (EXP4015) and an SQL `UPDATE` in the test database (EXP4006) throw, an application without a container is refused with EXP1014, and a snapshot that does not exist fails when `CI` is set. Options without effect and `verifyAllMocks()` are deprecated.

- 3e014b1: How a v4 application starts, stops and protects itself.

  **Start**

  - The providers' `bootstrap()` runs before the port opens, and `postServerInitialization()` after, so no request meets a provider that is not ready. A provider that calls the application's own address in `bootstrap()` has to do that in `postServerInitialization()`.
  - A start that fails in `postServerInitialization()` closes the port. A `bootstrap()` that never settles under `getRequestListener()` ends the process with status 1 and names the provider.
  - `bootstrap()` logs environment errors (EXP4008). `listen()` alone follows `NODE_ENV=test`.

  **Stop**

  - SIGTERM and SIGINT finish the running requests, then run the shutdown hooks: 10 seconds together, or `bootstrap(App, { port, shutdown: { timeout: 30_000 } })`. Requests have 8 of the 10, so a request or a provider that hangs does not keep `serverShutdown()` from running, behind v5's `serve()` neither.
  - A second signal ends the process at once.

  **Production**

  - An error nobody handled answers a problem document, not Express's HTML page. `setErrorHandler()` still wins.
  - The banner and all log lines are JSON. `EXPRESSOTS_LOG=text` gives text.

  **Interceptors**

  - `@Interceptor({ priority })` always counts, unless the instance has a `priority` of its own, and the lowest number runs first. The order on a route with several interceptors can change.
  - A route that names an interceptor that cannot run stops the start (EXP4017).
  - On a route with a guard, `next.handle()` now settles when the guards and the handler are done, as it did on other routes. So `TimeoutInterceptor` answers 408 there too, and measured times are real. A header set after `next.handle()` is too late.
  - An error after an interceptor has answered, such as a guard's refusal after a 408, no longer closes the keep-alive connection.

  **Protections**

  - `security` in the overrides of `applyPreset()` is merged with the preset's. EXP4010 is no longer raised.
  - `security()` also looks for `helmet`, `cors` and `express-rate-limit` from the entry file.

  **Removed, as announced:** `setEngine()` (use `this.Middleware.render()`), the `AppFactory` tombstone, `logSlowCalls`, `logAllCalls` and `builtIn.timeout.defaultTimeout`, which had no effect.

  `initializePathResolution()` says when it has no effect, in an ES module application, and gives the `imports` for `package.json`.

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

- Release v5.0.0-rc.1

### Patch Changes

- 752cb89: An application that exports its `micro()` compiles with `declaration: true` under pnpm. Its type names `MicroRequest`, which this package exports, and no longer a package below `@types/express` (TS2742).
- 9e383c7: An application always ends when it is stopped on Node 24 and 26. Before, `process.exit()` could now and then hang there, because of a problem in Node itself (nodejs/node#64274).
- 8375e4c: One connection can no longer take up the whole server. When a client sends its next requests before the first is answered, `AppExpress`, `micro()` and `createMicroAPI()` start at most 64 of them in a turn of the event loop and the rest in the turns after it, between which the other connections are served. All are answered, in order, and there is nothing to set. Behind `serve()` of `@expressots/micro/node`, a v4 application leaves this to `serve()`.
- 89e9e0e: Content negotiation. An application can break where a formatter throws, and in its types where it passes one of the two removed options:

  - `@XmlOptions`, `@CsvOptions` and `@YamlOptions` now shape the answer of their route, and `formatDefaults` that of each route. The options of a route win.
  - `@CsvOptions({ fields })` now limits the columns of the CSV. It is no protection: the same route sends all fields as JSON.
  - An answer as YAML has every value: lists under a key, lists of objects, lists of lists, and strings of several lines. Strings and keys that YAML would read as something else are in quotes. A Date and other values with `toJSON()` are written as in JSON, and `undefined` is left out.
  - When a formatter or a `transform` throws, the answer is the usual 500, and the cause is in the log. It was the data as JSON.
  - `prettyPrint` indents XML without a change to its values.
  - The options `attributeMap` (XML) and `lineWidth` (YAML) are no longer in the types. They never had an effect. An application that still passes them starts as before; in TypeScript, remove them.

  `micro()` with `setErrorHandler({ problemJson: true })` logs each refused request as one warning.

- bab6f17: `setErrorHandler()` without `problemJson` answers a body that is broken with 400 and one that is too large with 413, where 4.x answered 500. So does any request that middleware refused, which is a 4xx error with `expose: true`, and a path that cannot be decoded: `{ "code": 413, "error": "The request body is too large. Send a smaller body, or split it over several requests." }`. With `enableExceptionFilters` it is a problem document with the same status. Any other error is answered with 500, as before.

  What the body parser refuses is answered with a fixed text that names the fix, and nothing else of the error, with and without `problemJson`, with exception filters and without an error handler. That includes whatever is thrown in the parser's `verify` option, also an error made with `http-errors`, and a body that cannot be decompressed. The status stays. A client that compares the text, such as `request entity too large`, has to compare the status instead. To choose the answer, throw an `AppError` in `verify`: only that keeps its message, `errorCode` and `details`. Outside the parser, an error made with `http-errors` keeps its message as before.

  Each refused request is one line in the log, a warning without a stack: `Refused POST /orders with 403: entity.verify.failed: No signature`. For a body that cannot be parsed, production logs only `entity.parse.failed`, as the parser's message quotes a piece of the body.

- 54844f5: `ServiceProxy` describes its connection to the caller itself. The headers with which a service describes its own connection are no longer copied to the answer: `Connection` and the headers it names, `Keep-Alive`, `Proxy-Authenticate`, `Proxy-Connection`, `TE`, `Trailer` and `Upgrade`, as `Transfer-Encoding` was not before. The answers of a service that sends trailers arrive, without the trailers, and the caller's connection stays open for its next request whatever the service does with its own.
- 54844f5: A connection holds a bounded amount of finished answers that wait to be sent, 16 MiB, and is closed beyond it: the server sends the answer under way first, of which a client that is still sending may not get all, and a warning says so once. This holds for `serve()`, `toNodeHandler()`, `AppExpress`, `micro()` and `createMicroAPI()` on Node.
- bd602ff: The answer to a request body that cannot be read (broken JSON, too large, an unknown charset or encoding) carries the headers of `helmet` and `cors`, as the application's other answers do. It had neither where the parsers come first: with every preset that has `security`, with `parse()` before `security()`, with `add(express.json())` before `add(helmet())`, and in `micro()`. A page on an allowed origin can now read the `400`, `413` or `415`, and `X-Powered-By` is gone from it where `helmet` removes it.

  This works with `helmet` 6 to 9. Nothing has to change in an application, and its middleware runs in the same order. In these cases `helmet` and `cors` still count only from where they stand, so register them before the parsers:

  - inside `addConditional()` or a middleware of your own;
  - when you call `helmet()` or `cors()` yourself and a bundler has put the package into your own file, or the package is found neither from the working directory nor from the script that was started.

  `helmet` 9 returns a function without a name. The view of the middleware pipeline and Studio now show it as `helmetMiddleware`, in the category `security`, as they show earlier versions. `getRecommendations()` no longer says that security headers are missing in production when you added `helmet()` yourself.

- 035cb79: v5 is no longer called a preview.

  - **core, compat:** `FrameworkErrorCodeInfo` has no `preview` field any more, and no entry of `frameworkErrorCodes` carries it: every code is stable. Code that read `preview` can drop it.
  - **core:** `llms.txt` lists every error code a v5 project can meet, with what to do about it.
  - **cli:** `expressots check --help` says "v5 project". The v5 starter's `docs/agents.md` has the same list of codes, and the first command in its `AGENTS.md` also works in a project without the sample's `src/audit`.
  - **micro, adapter-express, studio-agent:** the README files and a type's comment name `@expressots/core`, not `@expressots/core/next`.

- Updated dependencies [87e8894]
- Updated dependencies [636eaf3]
- Updated dependencies [3e014b1]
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
- Updated dependencies [7bcb713]
- Updated dependencies [9bbc9ae]
- Updated dependencies
- Updated dependencies [7bcb713]
- Updated dependencies [7537f78]
- Updated dependencies [3474b28]
- Updated dependencies [ca35cd5]
- Updated dependencies [636eaf3]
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
  - @expressots/shared@5.0.0-rc.1
  - @expressots/studio-agent@5.0.0-rc.1

## 4.6.4

### Patch Changes

- aacfdd8: The gateway proxy, the service client, validation and the middleware of `createMicroAPI()`:

  - `ServiceProxy` answers 400 when the path after `pathRewrite` does not start with a single `/`, cannot be decoded or has a `.` or `..` segment. An empty path is `/`.
  - `ServiceProxy` follows a redirect inside the service and passes one that leads to another origin, or to a path that would be answered with 400, on to the caller, with its `Location`.
  - `ServiceProxy` and `ServiceClient` count for the circuit breaker only failures of the service: no connection, no answer in time and, in `ServiceClient`, a 5xx. These are retried, and in `ServiceClient` a 408 and a 429 too. `CircuitBreaker.execute()` takes a second argument, `isFailure(error)`, that says which errors count.
  - `ServiceClient` calls only the origin of its `baseUrl`. Put each value into a path with `encodeURIComponent()`. A redirect to another origin is followed without the configured headers, except from `http` to `https` on the same host with the default ports; credentials such as `Authorization` are left out there too.
  - Each parameter of a handler is validated by the schema its decorator names, otherwise by its type: `@validatedQuery(QueryDto) query, @body() dto: CreateDto` validates both.
  - `createMicroAPI()` runs an `ExpressoMiddleware` given to `Middleware.add()`, in the order it was added, and names an entry that it cannot run.

  What changes for a running application:

  - A path with a `.` or `..` segment, or one that cannot be decoded, gets 400 from `ServiceProxy`.
  - A redirect to another origin reaches the caller of `ServiceProxy` as the 3xx it is. So does a redirect of the service from `http` to `https`. `ServiceClient` follows it without your headers; a 307 or 308 sends the body there, as `fetch` does.
  - `ServiceClient` refuses an absolute URL to another origin. Create a `ServiceClient` with that `baseUrl`.
  - `ServiceClient` throws a 4xx other than 408 and 429 at once, without another try.
  - With `addValidation()`, a typed parameter beside one that names a schema is checked by the class-validator rules of its class: a value that breaks them gets 400. A value that keeps them reaches the handler as before, as it arrived: nothing is converted or left out, whatever `defaultOptions` says, and additional fields are no error. `autoDetection: false` turns the check off.
  - That check needs `class-transformer`. When it is missing, the application starts as before and logs the warning `EXP3002` with the fix: install it.
  - An `ExpressoMiddleware` added to a `createMicroAPI()` application runs.

- Release v4.6.4
- Updated dependencies [6fea6de]
- Updated dependencies
- Updated dependencies [6fea6de]
  - @expressots/core@4.6.4
  - @expressots/shared@4.6.4

## 4.6.3

### Patch Changes

- Release v4.6.3
- Updated dependencies [0daa456]
- Updated dependencies
- Updated dependencies [9b953ba]
- Updated dependencies [d9a6ccf]
  - @expressots/core@4.6.3
  - @expressots/shared@4.6.3

## 4.6.2

### Patch Changes

- 3afb0c1: Error answers are always sent as JSON, whatever content type the handler or a middleware had set for the answer that was not sent.

  - **Error handlers.** `{ code, error }` is `application/json`, and a problem document of a built-in exception filter is `application/problem+json`. A JSON type that is already set stays, `application/vnd.api+json` for example. Without exception filters, `problemJson: true` always sends `application/problem+json`.
  - **`sendErrorResponse()` of an exception filter.** A JSON type the filter sets itself stays. Any other type becomes `application/json`. Without a type it is `application/problem+json`, as before.
  - **Other answers of the framework.** A JSON type is also sent for a failed validation, a refused upload, `406`, the health check, the view debugger, a lazy module that is not ready, `404` of `micro()`, the errors of `createProxy()` and the `500` of `vercelAdapter()`.

  Status and body are the same as before, and so is everything a handler sends itself.

- 7ee2528: A v4 application with `"type": "module"` loads its optional packages. An ES module application whose `this.Middleware.security()` or preset had no effect now sends helmet's headers, applies its CORS settings and applies its rate limit. `parse()` with cookies, `compress()`, `session()`, `logger()`, `@FileUpload` and `render()` work there too. Before, each package was reported as not installed, and an upload was answered with 500.

  Check after the update of an ES module application:

  - The Content-Security-Policy that helmet sends, on pages with inline scripts or with scripts, styles or images from other origins.
  - The allowed CORS origins. Before, the application sent no CORS headers, so browsers let no other origin read its answers. Without a `cors` setting of your own, `security()` and its presets allow every origin, except `"strict"`, which allows none. Set `cors: { origin: [...] }` to name yours.
  - The rate limit. Requests over it are answered with 429.

  CommonJS applications find the same packages in the same folders as before. In both kinds, `EXP4011` and "not installed" now appear only when a package is missing. A package that is installed but fails while it loads is named with its error.

- Release v4.6.2
- 3afb0c1: `cloudflareAdapter()` and `awsLambdaAdapter()` keep the content type a handler sets for a string or a `Buffer`, and for JSON when it is a JSON type. `res.type("text/plain").send(text)` arrives as `text/plain`, and `res.type("application/problem+json").json(body)` as `application/problem+json`.

  - Without a type, or with an empty one, `send()` of a string is `text/html`, as before. Of a list of types the first is sent.
  - `json()` and `send()` of an object keep a JSON type only, such as `application/vnd.api+json`, with or without parameters. With any other type, or none, they send `application/json`, as before.
  - `send()` of a `Buffer` without a type is `application/octet-stream`, as in Express.
  - On AWS Lambda, strings and JSON are encoded as before, whatever type is set: as text, unless `binaryContentTypes` lists `text/html` for strings or `application/json` for JSON. A `Buffer` with a type follows `binaryContentTypes`, as before. A `Buffer` without a type goes out as text when its bytes are valid UTF-8, as before, and otherwise as base64, so that it arrives byte for byte.

- 0b8f9e9: A v4 start that fails early no longer ends without a word. When a field initializer, the constructor or `globalConfiguration()` of the application threw, and the caller of `bootstrap()` caught the rejection and ended the process, it ended with status 1 and no output at all, not even what the caller printed: output is held back during a start, so that the banner comes first, and a start that failed that early never let it go. `bootstrap()` now prints what was held back, in order, and then the error, whatever the caller does with it. The console works normally again afterwards, also for an application that catches the error and goes on.

  The same holds without `bootstrap()`, for `new App()` with `listen()` or `getRequestListener()`, and when the application itself calls `process.exit()` during its start: what was held back is printed at the latest when the process ends. A callback given to `process.stdout.write()` or `process.stderr.write()` is now called during a start too.

  A start that works prints the same as before.

- 8f25dc5: `PerformanceInterceptor` records in the application's own `PerformanceInterceptorService`, also when that is bound after `setupInterceptorsForExpress()`: with `bind()` or `rebind()`, up to the first request that runs the interceptor. The metrics of the new service stayed empty after `rebind()`, and `bind()` made it ambiguous (EXP1013). A subclass of `PerformanceInterceptor` that the setup creates keeps the service it was created with, as before.

  The warning EXP4017 about interceptors no longer comes after a start that failed or was stopped. A process that ends because nothing is left to do, while `postServerInitialization()` still waits, now gives it before it ends.

  When `listen()` cannot open its port, for example because another process took it a moment before, the start now ends there: `postServerInitialization()` and the providers' `bootstrap()` no longer run, no banner is printed and no signal handlers are added. `listen()` rejects as before.

- e715286: What a handler returns keeps the content type the handler has set, on every Express 5 version.

  - **A type set as a list,** as in `res.setHeader("Content-Type", ["application/problem+json"])`: with Express 5.3.0 it was replaced by `text/html`. The client now receives the first entry of the list, with `; charset=utf-8`, and with `Vary: Accept-Encoding` where answers are compressed, as for a type set as text.
  - **An empty type or an empty list:** the client now receives Express's default for the value, such as `application/json; charset=utf-8` for an object and `text/html; charset=utf-8` for a string.
  - This holds for every value a handler returns, in controllers, `@Render()` views, `micro()`, `createMicroAPI()` and the service proxy.

- Updated dependencies [cfc279c]
- Updated dependencies [3afb0c1]
- Updated dependencies [7ee2528]
- Updated dependencies [090b7b8]
- Updated dependencies [8e9abd6]
- Updated dependencies
- Updated dependencies [e67c224]
- Updated dependencies [c32d45c]
- Updated dependencies [8ad617e]
- Updated dependencies [0b8f9e9]
- Updated dependencies [8f25dc5]
- Updated dependencies [2352c8f]
- Updated dependencies [b2a06e1]
- Updated dependencies [062509a]
  - @expressots/core@4.6.2
  - @expressots/shared@4.6.2

## 4.6.1

### Patch Changes

- e4a6a86: The README's example of a v4 application behind a v5 one loads `.env` in `src/env.ts`, the first import of `main.ts`. It called `loadEnvSync()` below the imports, after `createApp()` had run.
- 0aadd6c: A response that fails halfway is ended, and every thrown value is an error. No application has to change.

  - With exception filters on, a handler, stream or interceptor that fails after part of the answer is out no longer leaves the connection open. The filters are asked first, as before, then the connection is closed, as it is without filters. The same goes for a filter that begins an answer and throws, or calls `context.next()`.
  - With filters on, an answer that is still being sent is not cut off: one a filter streams, or one a handler goes on with after `TimeoutInterceptor` gave up. It is ended once nothing has been sent for a minute.
  - `throw undefined`, `throw null`, `throw "route"` and `throw "router"` in a handler, an interceptor or a middleware class are the 500 of any unexpected error, in `micro()` too. They were a 404, or went on to the route. `next("route")` still goes on to the next route.
  - A middleware in `when()` or `unless()` that rejects is answered as an error.

- eb2a4c3: A result with a `then` is awaited like a promise, whatever its class, so an application works with any library's promises, also where a tool has replaced the global `Promise` or `Response`. In v5 this holds for all that `@expressots/core/next` calls; in v4 for lifecycle hooks, log transports, event handlers, upload filters and the condition of `unless()`.
- 8fd0c05: A function deployed without `NODE_ENV`, such as an AWS Lambda function that runs a server of its own, answers an error with a problem document (`application/problem+json`) when the application registered no error handler. An `AppError` keeps its status and message, any other error is a 500 with a fixed `detail`, and the log has the rest. It holds for `micro()`, for `createMicroAPI()` and for an application class. An application class that is started with `listen()` instead of `bootstrap()` answers the same with `NODE_ENV=production`. An application with an error handler, any other with `NODE_ENV=production` and one behind `awsLambdaAdapter()` answer as before.

  An application of `createMicroAPI()` without an error handler answers an error as the other two kinds do. In development that is a problem document with the message and the stack, where it was Express's HTML page.

- 5b1d035: Three answers no longer repeat the text of an internal error: each answers with a fixed sentence and logs the cause, with the route and the stack. The statuses are as before.

  - `@FileUpload()`: when the storage fails, the answer is `{ "error": "The upload could not be processed." }`. An error thrown by a `fileFilter` is answered and logged like any other failed upload. What multer, the form's parser or the callback of your `fileFilter` says still reaches the caller word for word. To tell the caller something from a storage, pass an `AppError` on.
  - A lazy module that cannot be loaded: `Failed to load module for route '/admin'.`
  - `createProxy()`: 502, 503 and 504 no longer have the member `service`, which held the address of the target, and `message` of a 502 is a fixed sentence. `error` is as before. If a client of yours reads `service`, remove that.

- 5b1d035: Limits given to `Middleware.upload()` now count for `@FileUpload()`; an upload above them is refused with 400.

  - The answer is the one a limit in the decorator gives, `{ "error": "File too large" }` for `fileSize`. All limits count: `fileSize`, `files`, `fields` and the others.
  - A limit in the decorator wins over the global one of the same name. To let one route take more, give it its own: `@FileUpload({ fieldName: "video" }, { limits: { fileSize: 500 * 1024 * 1024 } })`.
  - Look at the limits in your `Middleware.upload()` before you update, if you have uploads above them. A limit that multer refuses, such as `1.5` or `"10mb"` with multer 2.5, answers every `@FileUpload()` with 400 and is logged.
  - Nothing else is taken from there: `destination` has no effect on `@FileUpload()` in v4, and the comments that promised it are corrected. 5.0 will use it.

- bce91b0: `this.Middleware.add({ path, middlewares })` runs its middleware for the requests of its path with every way of writing the global prefix and the slashes: `/admin`, `admin` and `/admin/` are the same path, `/api`, `api` and `/api/` the same prefix, and a path that begins with the prefix, such as `/api/admin`, is taken as it is written too. It runs once for a request.

  After this update a middleware may run that did not run before, so look at the paths you gave to `this.Middleware.add()`. An entry whose `path` is empty or missing was skipped before; it now runs for everything below the prefix.

  - A path that fits no route is named at every start, with the nearest route (`EXP4014`). `expressots check` lists it.
  - A path Express cannot read, such as `/files/*`, stops the start with an error that names it (`EXP4014`).
  - The routes, the status of `@Http()`, `micro()`, `createMicroAPI()` and lazy modules read the prefix the same way.
  - An error of an `async handler()` is given to the error handler.

- b473857: `PermissionPreloaderMiddleware` is deprecated: it does nothing. Ask `IPermissionService` with the user's id (and the tenant's), or answer from the principal's `hasPermission()`, loaded in your AuthProvider's `getUser()`.
- f10d4f2: The framework's own 401 carries `WWW-Authenticate: Bearer`, and its 401 and 403 carry `Cache-Control: no-store`. A header the application has set on the response stays, so set `WWW-Authenticate` there to name another scheme. An answer your own handler or filter writes is not changed.
- Release v4.6.1
- 0aadd6c: A route is kept once for the "Did you mean" suggestions of a 404. Each start of an application in the same process added its routes again, so a missing route was answered more slowly with every application a test run had started. Suggestions are on outside production only.
- ca787a1: A provider whose `bootstrap()` still runs after 10 seconds is named in the log, once: the start waits for it. The texts about the start of a v4 application now say that the port opens before `postServerInitialization()` and the providers' `bootstrap()`, and how to be ready first: `await this.getRequestListener()` in an override of `listen()`, before `super.listen()`. They also name what differs then.
- 1cf413e: The start names a protection that is missing. When an application asks for one and does not have it, its log says so at every start and in every environment, production included, with a code, the reason and the fix. Every application still starts, and what is applied does not change.

  - `EXP4011`: `security()` or a preset asks for `helmet`, `cors` or `express-rate-limit`, and the package is not installed. The warning has the `npm install` command. It replaces the line "helmet not installed", which only development showed.
  - `EXP4012`: the `csrf` option of `security()` does nothing. It is deprecated: add a CSRF package with `this.Middleware.add()`, or set cookies with `SameSite` and check the `Origin` header.
  - `EXP4010`, for the overrides of a preset that drop its rate limit, is logged in every environment too.
  - `EXP4013`: a class is registered with a custom scope, as in `@provideInScope(X, "tenant")`. It has one instance for the whole application, and the warning names every such class. Controllers are not among them: they are new for each request. `provideInScope` is deprecated and its documentation says so: use `@provideSingleton()`, and pass a tenant's or user's id in each call.
  - Each is logged once per start, at `WARN`, and `expressots check --json` lists it under `warnings`. In tests it is logged once per process. `EXPRESSOTS_DEV_WARNINGS=off` does not turn these four off: fix the cause, or write `headers: false`, `cors: false` or `rateLimit: false` if it is meant.
  - `startupWarning()` is exported beside `devWarning()`, for a warning that belongs in every environment.
  - `setupAuthorization()` binds its default `IPermissionService` as a singleton. It was one instance before too.

- 6113f4f: When Studio's port is taken, the log says once which port it is, that the application runs on without Studio, and to set `EXPRESSOTS_STUDIO_PORT`. With the agent of 4.6.0, which reports Node's error only, it says the same.
- bce91b0: The fix of the `EXP4012` warning and the documentation comments name `this.Middleware.add()`. They named `addMiddleware()`, which the type of `this.Middleware` does not have.
- c366946: The options of the v4 interceptors work, or the start says that they do not. No order changes.

  - A route may name `LoggingInterceptor` or `PerformanceInterceptor` without `builtIn` in `setupInterceptorsForExpress()`. It is created for the first request, unless the application has bound its own by then. Until now such a route answered 500 (`PerformanceInterceptor`: with a guard) or logged an error.
  - New warning EXP4017, once for each class or option, at every start and in `expressots check`:
    - `builtIn.timeout.defaultTimeout` limits no route. Put `new TimeoutInterceptor({ timeout })` on the route.
    - The number in `@Interceptor({ priority })` is not read, and the order differs. Write `priority = 1;` as a field of the class.
    - An interceptor class outside the container gets `undefined` for what it injects. Add `customInterceptors: [X]`, or `@provide(X)`. If the container has the class and cannot create it, the code is that of its error, EXP1001 or EXP1002. `@optional()` says that `undefined` is meant.
  - The start says when no interceptor runs because the container cannot create what runs them, such as with a second binding for `Logger` (EXP1013): use `container.rebind(Logger)`. The routes answer as before.
  - `defaultTimeout`, `logSlowCalls` and `logAllCalls` are deprecated: they have no effect.
  - `builtIn.timeout` no longer logs that `TimeoutInterceptor` could not be resolved.
  - The comments of `pipeInterceptors()` and `combineInterceptors()` say that both run by priority.

- 078bad3: An application's own binding of a v4 interceptor is the one that runs, and EXP4017 appears only when it is true.

  - `bind()` and `rebind()` made after `setupInterceptorsForExpress()`, also in `postServerInitialization()`, replace a class named in `builtIn` or `customInterceptors`, up to the first request that runs it. One with a condition, such as `whenTargetNamed()`, counts only where the condition does. Until now they had no effect, without a word. If you have such a binding, it now runs. `rebind()` also replaces an earlier binding of your own. A second `bind()` beside your own is still not used, and the start now says so (EXP1013) and what runs instead.
  - The start looks for EXP4017 after `postServerInitialization()`, so a class bound there is no longer named. When that method has not ended after 10 seconds, it looks then. `expressots check` does not run that method, and says so in the finding.
  - A priority that `container.onActivation()` or a property with `@inject()` may set no longer counts as missing.
  - The examples of `PerformanceInterceptor` and `PerformanceInterceptorService` show the call they need, `setupInterceptorsForExpress()`.

- 78165bd: The comments your editor shows for interceptors say what an interceptor does on a route. Nothing changes at run time.

  - An interceptor runs before the guards and the handler. The route sends its own answer, so `await next.handle()` gives `undefined` and what the interceptor returns is not sent.
  - Errors of the handler go to the exception filters, not to a `catch` around `next.handle()`.
  - On a route with a guard, `next.handle()` returns before the guard has decided. `TimeoutInterceptor` and `PerformanceInterceptor` therefore work on routes without one. To measure any route, use `response.once("finish", …)`.
  - `setupInterceptorsForExpress()` says what each `builtIn` option does. For a timeout, put `new TimeoutInterceptor({ timeout })` on the route.

- 246eb09: With `setErrorHandler({ problemJson: true })`, four more refusals are RFC 9457 problem documents (`application/problem+json`). The statuses are as before, and the documents keep the members the answers had, so a client can go on reading them in 4.x. New code reads `detail` and `errors`: 5.0 drops the old members. An application without the option gets the same answers as before, to the byte.

  - `@FileUpload()`: `detail` is the text of the old member `error`. The cause of a storage failure still goes to the log only.
  - Content negotiation with `strictMode: true` (406): the new member `availableTypes` lists the formats the route offers. `error` and `message` stay.
  - `ValidateDTO`: the document of `@validatedBody()`, whose `errors` each have `field`, `message` and `code`. A field of a nested object is listed too, as `address.city`. `DTO` and `errorMessage` stay. **`errorCode` changes from `400` to `"EXP3003"`**, as in the other validation answers; the number is in `status`. It follows the option in `micro()` and `createMicroAPI()` too.
  - The rate limit of `security()` and of the presets (429): **the answer was plain text, so nothing of it can be kept**. `detail` is that text. `Retry-After` and the rate limit headers stay, and a `handler` or `message` of your own stays the answer.

- cc1c4b7: A v4 application stops cleanly and starts in the right environment in three more cases:

  - `stop()` closes the HTTP server also when `serverShutdown()` or a provider's shutdown fails. Every later step still runs. A provider's error is logged, as before; with one from `serverShutdown()`, `stop()` then rejects. A signal logs it and ends the process with 1, as before.
  - `listen()` without `bootstrap()` takes the environment from `NODE_ENV`, for `isDevelopment()` and Express's `env` too. The environment `bootstrap()` sets still wins.
    - With `staging` or another name of your own, such a `listen()` no longer ends the process that holds its port: it fails with `EXP4001`.
    - `NODE_ENV=test` is not followed yet: such an application, and one started by `createTestApp()`, stays in `development` until 5.0.
  - SIGTERM or SIGINT while `getRequestListener()` starts the application, alone or in front of `serve()`, no longer ends the process without the shutdown hooks. The start ends first, for 5 seconds at most, then the hooks run once and the process ends. A second signal ends it at once. A signal your own code listens for is left to that code, as before.

  The warning about a shutdown that takes too long no longer recommends `setShutdownTimeout`, which does not exist.

- 51dadcb: Comments and docs say what v4 does. The one change to code is a message in `@expressots/adapter-express`: the fix of `EXP4001` (port in use) now says to change `PORT` in `.env`, or to set it in the shell when no `.env` file has it. It said to start with another `PORT`, which does nothing while a `.env` file sets it.

  - `@scope()` and the scope given to `CreateModule([...], Scope.X)` are marked `@deprecated`: they have no effect on a controller, and `@scope()` does not register a service. Use `@provideSingleton()` for a service, and `configContainer([...], { defaultScope })` for the scope of controllers.
  - `defaultScope: Scope.Singleton` shares the fields of controllers and `@provide()` classes between all callers: keep nothing about a request in one.
  - `Scope.Request` is one instance per lookup in the container, not per HTTP request: a controller and all it injects share it, a middleware or guard gets its own.
  - Provider health and metrics are `this.Provider.checkHealth()` and `this.Provider.collectMetrics()`.
  - Up to four `.env` files are loaded, and the last one that sets a variable wins: `.env`, `.env.local`, `.env.{env}.local`, `.env.{env}`. A value in a file also replaces a variable already set in the environment, except `NODE_ENV`.

- ca787a1: A v4 application behind a proxy says so with `this.setTrustProxy(1)` in `globalConfiguration()` or `configureServices()`: the number of proxies, or all their addresses, as `trustProxy` of v5's `serve()` takes them.

  - `req.ip` is then the client's address, the same one v5 gives, so a rate limit counts clients behind one proxy apart. `req.protocol` and `req.hostname` follow the proxy's headers.
  - A value that would trust everyone, or is none, is refused with `EXP4006` when the method is called.
  - An application that does not call it answers as before.

- Updated dependencies [0aadd6c]
- Updated dependencies [eb2a4c3]
- Updated dependencies [636a266]
- Updated dependencies [5b17744]
- Updated dependencies [9e43f87]
- Updated dependencies [84f0d34]
- Updated dependencies [8fd0c05]
- Updated dependencies [bce0ca9]
- Updated dependencies [f921982]
- Updated dependencies [b5d4ba3]
- Updated dependencies [6d0f4e4]
- Updated dependencies [6d0f4e4]
- Updated dependencies [6d0f4e4]
- Updated dependencies [6d0f4e4]
- Updated dependencies [b5d4ba3]
- Updated dependencies [b5d4ba3]
- Updated dependencies [706b5f5]
- Updated dependencies [9dfe0f9]
- Updated dependencies [bce0ca9]
- Updated dependencies [5b17744]
- Updated dependencies [eb2a4c3]
- Updated dependencies [f10d4f2]
- Updated dependencies [5b1d035]
- Updated dependencies [bce0ca9]
- Updated dependencies [bce0ca9]
- Updated dependencies [343afe1]
- Updated dependencies [eb2a4c3]
- Updated dependencies [5b17744]
- Updated dependencies [bce0ca9]
- Updated dependencies [e4a6a86]
- Updated dependencies [cf18d3b]
- Updated dependencies [343afe1]
- Updated dependencies [bce91b0]
- Updated dependencies [78165bd]
- Updated dependencies [4d9c99a]
- Updated dependencies [106088a]
- Updated dependencies [e4a6a86]
- Updated dependencies [f10d4f2]
- Updated dependencies [0aadd6c]
- Updated dependencies
- Updated dependencies [f921982]
- Updated dependencies [b473857]
- Updated dependencies [ca787a1]
- Updated dependencies [1cf413e]
- Updated dependencies [f921982]
- Updated dependencies [c0283f6]
- Updated dependencies [54b48d8]
- Updated dependencies [bce91b0]
- Updated dependencies [0aadd6c]
- Updated dependencies [c366946]
- Updated dependencies [078bad3]
- Updated dependencies [78165bd]
- Updated dependencies [246eb09]
- Updated dependencies [51dadcb]
- Updated dependencies [ca787a1]
- Updated dependencies [140c754]
- Updated dependencies [7ff1cc4]
- Updated dependencies [f10d4f2]
  - @expressots/core@4.6.1
  - @expressots/shared@4.6.1

## 4.6.0

### Minor Changes

- e07acca: `AppExpress` can answer behind a v5 application without a port of its own. `getRequestListener()` starts it as `listen()` does, with its middleware, routes, error handling and start hooks, and resolves to a Node request listener for `serve(app, { fallback })` from `@expressots/micro/node`:

  ```ts
  const v4 = new App();

  await serve(app, { port: 3000, fallback: await v4.getRequestListener() });
  ```

  - It opens no port, stops no other process, prints no banner, starts no Studio agent and handles no signal: `serve()` owns those. A start that fails rejects with the error `listen()` gives.
  - `stop()` is new too: it runs the providers' `shutdown()` and `serverShutdown()`, once, and closes the server if `listen()` opened one.
  - `listen()` does what it did.

  The example for `setStudio()` now calls it in `globalConfiguration()`. In `configureServices()`, where it was shown, the agent has already started and the settings are ignored.

- a0ce887: A class with two decorators that register it, such as `@provide(X)` and `@controller("/x")`, now stops with `EXP4009`, which names the class, both decorators and the one to remove: "remove @provide(X): @controller() registers it". Before, it stopped with "Cannot apply @fluentProvide decorator multiple times" or "Cannot apply @injectable decorator multiple times".

  It covers `@controller`, `@provide`, `@provideSingleton`, `@provideTransient`, `@provideInScope` and `@Provider` in any order, and `@injectable()` below one of them. `expressots check` shows the code, and `expressots check --json` has it with the fix.

- v5 preview, expressots upgrade and six security fixes for v4
- 07fa794: `serve(app, { fallback: await v4.getRequestListener() })` stops the v4 application behind it by itself, so its `shutdown()` and `serverShutdown()` hooks run without a line for them in `main.ts`.

  - It stops the v5 application first, then v4, also when the first fails, and once: on SIGTERM and SIGINT, when the server is closed, and when `serve()` fails to start. After a signal the exit status is 1 if either failed; a v4 provider whose `shutdown()` fails is only logged, as with `bootstrap()`. `shutdown.timeout` covers both together.
  - A `main.ts` that still has `stop: () => app.stop().finally(() => v4.stop())` works as before: v4's hooks run once.
  - In production a fallback that did not stop cleanly, or took too long, is one line of JSON. "The server stopped" is logged once both halves have stopped, and "The server did not start" after the fallback was stopped.
  - `AppExpress.stop(signal?)` hands the signal to the hooks, and `serve()` passes the one it stops on.
  - An Express application, or any `(req, res) => ...`, given as `fallback` is served as before and not stopped. `toNodeHandler()` stops nothing.
  - `serve()` with a port that is not one, such as `"abc"`, now stops the application it had started before it rejects.

- 654c544: In development the application now says at the start when `@validatedBody()`, `@validatedQuery()`, `@validatedParam()` or `@validatedHeaders()` names no schema and nothing else says what to check. The warning (`EXP3001`) comes once per handler, with the reason and the fix, such as `@validatedBody(CreateUserDto)`. Which requests are accepted does not change, and production does no extra work.

  The description of `EXP3001` covers this case too.

### Patch Changes

- 29611e3: `enablePreloading`, `enableCaching`, `scopeExtractors` and `defaultGuardPriority` of `setupAuthorization()` and `setupAuthorizationForExpress()` are deprecated: they never had any effect. In development one warning names those the application sets. Which requests are let in does not change.

  Remove them. What does work:

  - `enablePreloading`: load permissions in your AuthProvider's `getUser()`, and answer for them in the principal's `hasPermission()`.
  - `enableCaching`: a result is cached only for a guard whose `@Guard()` says `cacheable: true`.
  - `scopeExtractors`: bind your own `IScopeExtractor` before `setupAuthorizationForExpress()`.
  - `defaultGuardPriority`: set `priority` in the `@Guard()` of each guard.

- 78aa8fe: Security: middleware grouped with `combine()` or `sequence()` continues only when each one calls `next()`, as Express does. An async middleware in a group that neither calls `next()` nor sends a response now leaves the request unanswered: call `next()` to continue.
- 78aa8fe: Security: CORS credentials are allowed only for origins the application names. The `api` middleware preset no longer allows credentials by itself, `credentials: true` without an `origin` has no effect, and `credentials: true` with an `origin` that accepts every origin refuses to start with `EXP4005`. If a front end on another origin sends cookies to your API, list it: `applyPreset("api", { security: { cors: { origin: ["https://app.example.com"], credentials: true } } })`. An override replaces the preset's whole `security` setting, so include the `headers`, `cors` and `rateLimit` values you want to keep.
- 78aa8fe: Security: a route that declares a guard is never served without it. When a route or controller uses `@UseGuards`, `@RequireRoles`, `@RequirePermissions`, `@RequireAuthentication` or `@RequireOwnership` and authorization is not set up, the application now refuses to start with `EXP4004`, naming the routes and the call to add: `setupAuthorizationForExpress()` in `configureServices()`. A guard's decision is now always taken for the request and the guard it belongs to, and `@RequirePermissions()` with no permission is an error.
- 7385f55: `permissionHierarchy` of `setupAuthorization()` and `setupAuthorizationForExpress()` is deprecated: no guard ever read it, so it lets nobody in. In development the application says so once at the start. Which requests are let in does not change.

  Have the principal's `isInRole()` return `true` for the roles a role includes, and its `hasPermission()` for their permissions. The `IPermissionHierarchy` service stays, and still answers code that asks it directly.

- 56b4d8a: Runtime dependencies move to their current releases: `qs` 6.17.2 in the Express adapter, and OpenTelemetry SDK 3.2 (`sdk-node` 0.303, `auto-instrumentations-node` 0.85) in the Studio agent.
- 78aa8fe: Two security fixes for v4 applications:

  - **`@FileUpload()`:** the request is answered once the upload and the handler are done. It was answered before, and the second answer ended the server process. An upload multer refuses gets its 400 also where the handler does not take the response, and an error of the handler reaches the error handler.
  - **Guards given as a class**, such as `@UseGuards(AuthenticatedGuard)`: an answer is remembered for the request itself, no longer for its id. A caller who repeated the id of another request could get in where the application takes the id from a header. Nothing is kept once the request is gone; memory grew with every request a guard let in.

- 78aa8fe: A schema is applied to the value its parameter reads, in every class that serves the route:

  - A route that a controller inherits from a parent class is checked with the schemas the parent names in `@validatedBody(Schema)`, its siblings and `@Validate(Schema)`. They were ignored, so the input reached the handler unchecked. A child that names schemas for the method itself uses its own.
  - With `addValidation()`, the rules of a parameter's type are applied to what its decorator reads: `@query()`, `@param()`, `@headers()` and `@cookies()`, a named value included. They were applied to the body, which then replaced the argument. The caller of `@principal()` is no longer replaced by the request's body.
  - `@Validate(Schema)` checks what the parameter's own decorator reads, in either order, and not always the body.

  Requests that passed unchecked can now be answered with 400.

- Updated dependencies [a0ce887]
- Updated dependencies [3b6d541]
- Updated dependencies [29611e3]
- Updated dependencies [05e9c1e]
- Updated dependencies [1638f86]
- Updated dependencies [6a0bc8b]
- Updated dependencies [05e9c1e]
- Updated dependencies [a0ce887]
- Updated dependencies [0c2f48e]
- Updated dependencies [7ffc33b]
- Updated dependencies [20327e7]
- Updated dependencies [79656ac]
- Updated dependencies [3026c91]
- Updated dependencies [e9ad075]
- Updated dependencies [7385f55]
- Updated dependencies [107d77d]
- Updated dependencies [98b7f46]
- Updated dependencies [cc22131]
- Updated dependencies [42f534b]
- Updated dependencies [91ae829]
- Updated dependencies [78aa8fe]
- Updated dependencies [1bf6e53]
- Updated dependencies [d4b8996]
- Updated dependencies [e5fb049]
- Updated dependencies [e2347d2]
- Updated dependencies [7114459]
- Updated dependencies [3b6d541]
- Updated dependencies [1bf6e53]
- Updated dependencies [aeac1aa]
- Updated dependencies [78aa8fe]
- Updated dependencies [6a75a33]
- Updated dependencies [5c4e39b]
- Updated dependencies [01dc34e]
- Updated dependencies [84e8480]
- Updated dependencies [e2347d2]
- Updated dependencies [7385f55]
- Updated dependencies [84e8480]
- Updated dependencies
- Updated dependencies [cdc1059]
- Updated dependencies [a980a73]
- Updated dependencies [e2347d2]
- Updated dependencies [613313a]
- Updated dependencies [654c544]
- Updated dependencies [78aa8fe]
- Updated dependencies [6bea988]
- Updated dependencies [596c9ef]
- Updated dependencies [654c544]
  - @expressots/core@4.6.0
  - @expressots/shared@4.6.0

## 4.5.2

### Patch Changes

- 4f36b41: `console.error(error)` in an `AppExpress` application prints the error's message and stack again, instead of `{}`. The application replaces the console methods while it starts, to show its banner first, and the methods it left in place afterwards printed objects with `JSON.stringify`, which drops an `Error`'s `message` and `stack`. They now format their arguments as Node's own `console` does: an `Error` with its stack, objects inspected, and placeholders such as `%s` and `%d` filled in.

  Express 5.3.0 made this visible in production: it logs an error that no handler answered with `console.error(error)`, so such an error was logged as `{}`. Applications built with `micro()` were not affected.

- ExpressoTS 4.5.2 fixes two things: console.error(err) in an application class prints the error and its stack again instead of {} (most visible in production with Express 5.3.0), and a validation error now names a key the schema doesn't allow in its field.
- Updated dependencies
- Updated dependencies [b799a29]
  - @expressots/core@4.5.2
  - @expressots/shared@4.5.2

## 4.5.1

### Patch Changes

- 2085a99: `cloudflareBindings<Env>()` accepts an optional binding in a project compiled with `strictNullChecks`. With `CACHE?: KVNamespace` in `Env`, `bindings.kv("CACHE")` did not compile, because the binding's type includes `undefined`. The token's value type keeps the `undefined`, and a binding of the wrong kind is still rejected. Types only; nothing changes at runtime.
- `@expressots/micro` on AWS Lambda without `NODE_ENV` now answers errors as production, with no error messages or nearby routes leaked, matching core; and `cloudflareBindings<Env>()` in adapter-express accepts optional bindings under `strictNullChecks`.
- Updated dependencies
  - @expressots/core@4.5.1
  - @expressots/shared@4.5.1

## 4.5.0

### Minor Changes

- 4.5.0: a new fetch-native runtime, `@expressots/micro`, with typed Cloudflare bindings and a Node adapter. New Cloudflare Workers are built on it at 6 KiB, against about 202 KiB, with no `nodejs_compat`. Workers and Lambda with no `NODE_ENV` no longer send error details to clients. Existing applications are otherwise unchanged.

### Patch Changes

- 60ac03e: An AWS Lambda function with no `NODE_ENV` answers errors as production, as a Cloudflare Worker does since the previous fix. Lambda does not set `NODE_ENV`, so a `micro()` application behind `awsLambdaAdapter` sent an unexpected error's message, and with no error handler its stack trace, to the client. `isProductionEnvironment()` now treats a runtime with `AWS_LAMBDA_FUNCTION_NAME` set as production when `NODE_ENV` is not set.

  The adapter's own fallback for an error nothing else answered sent the error's message as `{ error }`. It now sends `{ "error": "Internal Server Error" }`, as the Cloudflare and Vercel adapters do, and the message goes to the log.

- 0a8adae: A Cloudflare Worker with no `NODE_ENV` answers errors as production. A Worker has no `NODE_ENV` unless one is configured, and an unset one used to count as development, so a deployed `micro()` application sent an unexpected error's message, and with no error handler its stack trace too, to the client, and listed the routes close to a path that matched none.

  - `isProductionEnvironment()` in `@expressots/core` decides it for everything an error response may tell: `NODE_ENV` when it is set, and production on Cloudflare Workers when it is not. Elsewhere an unset `NODE_ENV` is still development.
  - To keep detailed errors under `wrangler dev`, set `NODE_ENV=development` in `.dev.vars`. `expressots new` with the Cloudflare target now writes that file, and keeps it out of git.

- Updated dependencies [60ac03e]
- Updated dependencies
- Updated dependencies [0a8adae]
  - @expressots/core@4.5.0
  - @expressots/shared@4.5.0

## 4.4.1

### Patch Changes

- Introspection and Route performance adjustments
- Updated dependencies
  - @expressots/core@4.4.1
  - @expressots/shared@4.4.1

## 4.4.0

### Minor Changes

- 64ed89b: `expressots check` tells you whether the application would start, without starting it.

  It runs the project's entry point the way `expressots dev` does, as a check
  run: the framework builds the container, runs the application's configuration
  and resolves every controller with its dependencies, then exits before it
  would listen. A wiring mistake is reported as the error a real start would
  raise, with its code and fix (`EXP1001`, `EXP1002`).

  - No port is opened and nothing is stopped, so it is safe next to a running
    dev server and usable in CI.
  - Exit status `0` when the check passes, `1` when it does not.
  - `expressots check --json` prints one JSON object: the counts of controllers,
    routes and providers on success, or the error with its code, requester,
    dependency chain and fix.
  - `--timeout <seconds>` (default 60) stops an application that never finishes
    starting.

  Without the CLI, the same run is `EXPRESSOTS_CHECK=1` in front of the command
  that starts the application, e.g. `EXPRESSOTS_CHECK=1 node dist/main.js`.
  `EXPRESSOTS_CHECK_RESULT=<file>` also writes the outcome to a file as JSON.

  It finds what starting finds. The application's own startup code runs, so a
  provider that connects to a database in its constructor still connects.
  `postServerInitialization()` is not called, and Studio is not started.

  `@expressots/core` exports `isCheckRun()`, `reportCheckResult()` and
  `describeCheckFailure()` for adapters.

- a342db4: Development warnings for three cases where a request is served and the framework does less than the source says.

  Each prints once, names the handler where it applies, says why and what to
  change, and carries a code:

  - `EXP2001`: a handler takes `@body()` and gets `undefined` although the
    request carried a body, because no body parser handled it. The handler used
    to fail later with an unrelated `TypeError`.
  - `EXP3001`: validation is on, but the build emitted no decorator metadata
    (tsx, esbuild), so the class of a handler's `@body()` is unknown and its
    rules are not applied. The same source built with `tsc` rejects the body.
    `@validatedBody(YourDto)` works in both.
  - `EXP3002`: validation is on, but class-validator or class-transformer could
    not be loaded, so values are accepted unchecked.

  The warnings are off in production (`NODE_ENV=production`), and
  `EXPRESSOTS_DEV_WARNINGS=off` turns them off anywhere. Nothing else changes:
  the same requests are accepted and rejected as before.

  `@expressots/core` exports `devWarning()` and `devWarningsEnabled()` for
  packages that build on the framework.

- 52ef21a: Error responses name a problem type the project can publish a page for.

  The `type` member of an error response pointed at `expressots.dev` (27
  places) and `expressots.com` (4). The project owns neither domain, and neither
  answers. Every type now lives under the documentation site:
  `https://doc.expresso-ts.com/docs/errors/<name>`.

  - **A value changes.** A client that compares `type` against the old address
    has to compare against the new one. The names after `/errors/` are the same,
    with one exception: validation responses in the `rfc7807` format used
    `…/errors/validation` and now use `…/errors/validation-failed`, like every
    other validation error.
  - An `AppError` created with a status code that has no page of its own (402,
    418, 429, 503 and the like) used to get `…/errors/<status>`. It now gets
    `about:blank`, which is what RFC 9457 names for a problem that says no more
    than its status code, and which is never a dead link. Statuses 400, 401,
    403, 404, 409, 415, 422 and 500 get their named type.
  - `errorTypeUri(name)`, `errorTypeUriForStatus(status)`, `ERROR_TYPE_BASE_URI`
    and `ERROR_TYPE_BLANK` are exported from `@expressots/core`, for a filter or
    handler that builds its own problem document.

  A type passed explicitly (`new AppError(message, status, service, { type })`)
  is sent unchanged.

- 96e9c91: Applications built with `micro()` can answer errors as problem documents and validate a request body.

  - `app.setErrorHandler({ problemJson: true })` answers every failure as an RFC 9457 problem document (`application/problem+json`), in every environment: an error a route throws, and a request for a route that does not exist. An `AppError` keeps its status and message. Any other error is answered with 500 and logged, and its message is sent outside production only. Passing a function still installs a handler of your own.
  - `validateBody(schema)` is middleware for a route written as a function, where there is no parameter to put `@validatedBody` on: `app.post("/users", validateBody(CreateUser), (req) => ...)`. The schema is a zod schema, a yup schema or a class-validator class. A body that does not pass is answered with 400 and the list of fields that failed, and the handler does not run.
  - With no error handler set, a micro application now answers an uncaught error with a problem document outside production, as an application class does since this release. In production it answers as before.
  - The 404 response of a micro application carries the code `EXP2003`.

  The `micro` template uses both: it calls `setErrorHandler({ problemJson: true })`, ships one validated route, and its test runs against the application the template exports.

- 6f73411: An application serves the controllers its modules list, and only those.

  Until now every class decorated with `@controller` was served as soon as its file was loaded, whether or not a module given to `configContainer()` listed it. The module list had no say in which routes existed.

  **This can stop an application from starting after the upgrade.** If a controller is loaded and no module lists it, the start is refused with `EXP4002`, which names the controller. Its routes would otherwise have turned into 404s without a word. There are three ways out, and the message gives all three:

  - Add the controller to a module: `CreateModule([UserController])`, and give that module to `configContainer()`. This is what the templates, the examples and `expressots generate` have always done, so an application built that way is not affected.
  - `configContainer(modules, { controllers: "listed" })`: serve the listed controllers and leave any other loaded controller out, without complaint. For a process that loads the controllers of more than one application, such as a test file that builds two.
  - `configContainer(modules, { controllers: "discovered" })`: serve every loaded controller, as before.

  `expressots check` reports the refusal with its code, so it can be caught in CI before a deploy.

  `getModuleControllers(module)` is exported from `@expressots/core` and returns the controllers a module lists.

- 2d6e166: A start no longer stops another process to take its port, except in development.

  When the port was taken, every start looked up the processes using it and
  killed one, in every environment. Two things were wrong with that.

  - **It ran in production.** A second service on the same host and port, or the
    instance a deployment was about to replace, was killed without a word.
  - **It did not look for the listener.** The lookup returned every process with
    a socket on that port number, including a client with a connection to it: a
    browser with the application open, or a process talking to another host's
    service on the same port number.

  Now:

  - Only a process that **listens** on the port is ever stopped.
  - That happens only in **development** (environment `development` or `local`,
    and never with `NODE_ENV=production`), where the process on the port is
    almost always the previous run a hot reload left behind.
  - Anywhere else the start fails, the other process keeps running, and the
    error says who holds the port and what to do:

  ```text
  Port 3000 is in use by process 48213.
    Why: outside development the framework does not stop another process to take its port, and this is production.
    Fix: stop that process, or start on another port, for example PORT=3001.
    Code: EXP4001
  ```

  **If a deployment relied on the new instance killing the old one,** stop the
  old instance first. Process managers and container platforms already do.

- 66923e4: One shape for an error response: an RFC 9457 problem document.

  A failed request was answered in three shapes, depending on what caught the
  error: Express's HTML page, `{ code, error }` from the built-in handler, and a
  problem document for a few specific failures.

  **Opt in for every environment.** `setErrorHandler` takes a new option:

  ```ts
  this.Middleware.setErrorHandler({ problemJson: true });
  ```

  With it, an error a handler throws, an error no exception filter handled, a
  request for a missing route and a request that fails validation are all sent as
  `application/problem+json`:

  ```json
  {
    "type": "https://doc.expresso-ts.com/docs/errors/not-found",
    "title": "Not Found",
    "status": 404,
    "detail": "User 42 not found",
    "instance": "/users/42",
    "code": 404,
    "error": "User 42 not found"
  }
  ```

  - `code` and `error` are the two members of the response the built-in handler
    sent before, kept so a client that reads them keeps working. The media type
    is what changes, which is why this is opt-in.
  - An unexpected error is answered with 500 and logged through the framework's
    logger. Its message is sent as `detail` outside production only; in
    production `detail` is a fixed sentence.
  - A malformed request body is answered with 400, not 500: an error from
    middleware keeps the status it carries.
  - Without the option, `setErrorHandler()` answers exactly as before.

  **A default that changes outside production.** An application that registers no
  error handler answered an uncaught error with Express's HTML page, stack trace
  included. Outside production it now answers with a problem document that
  carries the same information as data: the error's message in `detail` and its
  stack trace in `stack`. The error is logged through the framework's logger, so
  it follows the log format, `EXPRESSOTS_LOG=json` included. A development
  warning (`EXP2002`) says once that production does not behave this way.

  A missing route outside production was already answered with a problem-shaped
  body; it is now sent as `application/problem+json` instead of
  `application/json`.

  **Production is unchanged** for an application that registers no error handler:
  Express's page, as before. That default changes in 5.0.0.

  **Codes.** Problem documents for failures the framework detects carry an
  `errorCode`: `EXP2002` (unhandled error), `EXP2003` (route not found),
  `EXP2004` (unsupported media type) and, with `problemJson`, `EXP3003`
  (validation failed).

  `problemFromError`, `sendProblem`, `statusOfError`, `statusTitle`,
  `problemInstance` and `PROBLEM_JSON` are exported from `@expressots/core` for
  a custom handler or filter that wants the same document.

- Errors that say what to change, check and inspect, one JSON error shape.
- be2b6b0: `@validatedBody(schema)` applies its schema: zod and yup included, and without further setup.

  A decorator that names a schema says the value is validated. In three cases it
  was not, and nothing said so.

  - **A zod or yup object schema was never recorded.** The decorator took it for
    an options object, because both libraries give an object schema a `partial`
    method and options were recognised by `"partial" in value`.
    `@validatedBody(z.object({ … }))` validated nothing. Options are now
    recognised as a plain object literal whose keys are all option names.
  - **Only class-validator had an adapter registered.** A zod or yup schema found
    no adapter, and the value passed. The zod and yup adapters, which ship in
    `@expressots/core`, are now registered by default. They recognise their
    schemas by shape and load nothing until used, so this costs an application
    without those libraries nothing. `addValidation({ adapters: [ZodValidatorAdapter] })`
    still works and is no longer needed.
  - **Without `this.Middleware.addValidation()` the decorators did nothing.** A
    schema named in `@validatedBody`, `@validatedQuery`, `@validatedParam` or
    `@validatedHeaders` is now applied either way. `addValidation()` still
    switches on what is inferred: validation from a parameter's type, and smart
    field detection.

  A schema that no registered adapter can apply is refused instead of ignored:
  the request is answered with 500 and the log carries `EXP3004`, the handler's
  name and the fix (register an adapter with `addValidation({ adapters })`).

  **If you upgrade and a route starts answering 400,** its `@validatedBody`
  schema is being applied for the first time. Until now that route accepted
  every body.

### Patch Changes

- 002c341: `expressots check` no longer starts a micro API for real.

  An application built with `micro()` or `createMicroAPI()` reaches the port by
  its own `listen()`, which did not know about check runs: `expressots check`
  started the server, took the port, and waited until its timeout. Both now stop
  before listening in a check run, report the routes that registered, and exit
  with status 0.

- d4a92e2: Raise dependency versions to patched releases.

  - `@expressots/cli`: `cross-spawn` 7.1.2 (command injection on Windows when
    spawning batch files) and `glob` 14.0.7.
  - `@expressots/adapter-express`: `qs` ^6.16.1.
  - `@expressots/studio-agent`: `glob` ^14.0.6.

- e653f28: Print the full startup banner only for a person at a terminal.

  - The default banner style in development is now `full` only when standard
    output is a TTY and `NODE_ENV` is not `test`. Otherwise it is `compact`:
    four log lines, about 0.7 KB, where the full banner was about 3.4 KB. This
    is what a CI job, a log file or a coding agent running the app now gets.
    An explicit `style` passed to `setBanner()` still wins.
  - An application started without `bootstrap()`, such as one under
    `createTestApp`, is now named by `NODE_ENV` in its startup output. A test
    run reads `Environment: test`; it used to read `development`. Only the
    printed label changes: `isDevelopment()` and Express's `env` setting are as
    before.

  New export: `isInteractiveTerminal()`. `getDefaultBannerConfig()` and
  `resolveBannerConfig()` take an optional `interactive` argument.

- aedfcb4: A request to a controller costs less: about 14% less CPU on a route that returns a small JSON object.

  Measured on one machine, as CPU time of the server process per request, with the application of the HTTP comparison in the benchmark repository: 194 microseconds before, 167 after. In the same session Express, which the framework runs on, took 126, and NestJS 146.

  - The controller, method and guards of the route were written onto every request as five fields (`req.__expressotsController` and four more). Five fields added to the object Node and Express have already filled moves it out of the engine's fast representation, which slows every later read of the request. They are now kept beside the request and read through accessors, so a reader sees the same five fields. This is the largest single part of the gain.
  - With no auth provider, the request context is made without a promise.
  - What a route renders, how its response is negotiated and whether a parameter names a schema are read once, when the route is registered.
  - The validation service is not called for a route it has nothing to validate on.
  - A handler that returns a value, not a promise, is not waited for.
  - The middleware that sets the default status code no longer builds a path to look up when no route declares a status code, and compiles the patterns of routes with parameters once, where it compiled them for every request without an exact match.

  No behaviour changes. One timing does: with no auth provider, the middleware that follows the request context now runs in the same tick, where it ran one tick later.

- b912702: A path parameter reaches its handler in the type its own method declares.

  `@param("id") id: number` asks for `req.params.id` as a number. In a build that emits decorator metadata (`tsc`, so every production build and every Jest run), each route's conversion was also added to all the routes the controller had declared before it. A route's parameters were then converted once more for every route declared after it, with that route's parameter types. With three routes taking a string, a number and a boolean, the first route's handler received `0` for `/by-name/abc`. Only the route declared last was right.

  Each route now carries its own conversion and no other. A parameter is matched by its name, so `@param("id")` is converted to its declared type wherever it stands among the method's parameters. A route with no number or boolean path parameter carries no conversion at all.

  What an upgrade can see: a handler that was handed a wrong value for a path parameter (a number where it declares a string, `NaN`, `0` or `false`) now gets the value that was sent, in the declared type.

- 8a08f1b: Body validation with a class-validator class now runs. It was being skipped.

  With `this.Middleware.addValidation()` on, a body typed with a class-validator
  class (`@body() dto: CreateUserDto`) was never checked against the class's
  rules. The framework reported class-validator and class-transformer as "not
  installed" although they were, skipped validation, and let the request through.

  **What changes for an application:** a body that breaks the class's rules is
  now answered with `400`, as documented. Requests that were wrongly accepted
  before will start to be rejected.

  What was wrong, and is fixed:

  - CommonJS applications: the adapter loaded the validation adapter with a
    dynamic `import("@expressots/core")`, which loads core's ESM build as a
    second copy of the framework. It is now a static import.
  - ES module applications: core's ESM build could not load any optional package
    (class-validator, class-transformer, zod, render engines, multer), nor write
    an in-memory database snapshot to a file, because it relied on `require` and
    on `import.meta` read through `eval`. It now resolves packages from the
    application in both builds.
  - Applications tested with Jest: an application with validation on could not
    start, because Jest refuses an `import()` made by the code it runs. The
    import is static now, and optional packages are loaded with `require` where
    `import()` is refused.
  - The warning for a package that is installed but fails to load no longer says
    "not installed": it gives the reason.
  - `class-transformer` is declared as an optional peer dependency of
    `@expressots/core`, next to `class-validator`. Validation needs both.

  Validation is still skipped, with a warning, when one of the two packages is
  missing. A build that does not emit decorator metadata (tsx, esbuild) still
  cannot tell which class a body is.

- Updated dependencies [59877ed]
- Updated dependencies [64ed89b]
- Updated dependencies [a342db4]
- Updated dependencies [ab2f1e8]
- Updated dependencies [8104c75]
- Updated dependencies [52ef21a]
- Updated dependencies [faa616a]
- Updated dependencies [96e9c91]
- Updated dependencies [6f73411]
- Updated dependencies [2d6e166]
- Updated dependencies [66923e4]
- Updated dependencies [e653f28]
- Updated dependencies
- Updated dependencies [512eb61]
- Updated dependencies [be2b6b0]
- Updated dependencies [4276516]
- Updated dependencies [8a08f1b]
  - @expressots/core@4.4.0
  - @expressots/shared@4.4.0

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
  - @expressots/core@4.3.1
  - @expressots/shared@4.3.1

## 4.3.0

### Minor Changes

- 72721b3: Add typed Cloudflare binding providers to the micro API.

  `cloudflareBindings<Env>()` creates tokens for KV, D1, R2 and Queue bindings
  that route handlers resolve with `req.services.get(token)`, typed from the
  Worker's own `Env`. `micro()` and `cloudflareAdapter()` accept the request
  type as a generic (`micro<CloudflareRequest<Env>>()`), so handlers see
  `req.cloudflare.env` and `req.services` without casts. Values are resolved
  from the current request's environment on every call; nothing is cached at
  module scope. A binding missing from the environment raises
  `CloudflareBindingNotFoundError` with a stable `code`.

- Release v4.3.0

### Patch Changes

- a983f25: The port-conflict recovery in `AppExpress` no longer builds shell command
  strings. Port lookup and process termination run through `execFile` argument
  arrays (and `process.kill` on POSIX), the port is validated first, and on
  Windows only the local-address column of `netstat` is matched.
- Updated dependencies [f7592b3]
- Updated dependencies [834c930]
- Updated dependencies
  - @expressots/core@4.3.0
  - @expressots/shared@4.3.0

## 4.2.1

### Patch Changes

- 2b5fced: Cut the full-framework stack out of `micro()` builds.

  `micro()` called `AppExpress.disableBuffering()` — one static call, to turn off
  the banner-first log buffering it does not use. Importing `AppExpress` for it
  pulled in `inversify-express-server`, the DI container and `middleware-service`,
  so every micro build carried the entire full-framework stack.

  The buffering state machine moves to its own dependency-free module that both
  `AppExpress` and `micro()` import. `AppExpress.startLogBuffering()` and
  `AppExpress.disableBuffering()` keep working exactly as before — they now
  delegate — so there is no public API change.

  Measured on a scaffolded Cloudflare Worker:

  ```
  before:  2428.83 KiB raw / 537.36 KiB gzip
  after:   1713.68 KiB raw / 396.82 KiB gzip   (-26%)
  ```

  Node applications are unaffected: the banner still renders before the buffered
  startup logs flush, verified by booting the starter example.

- Release v4.2.1
- 2b5fced: Fix `createTestApp()` failing under Jest — the default scaffold's own test
  suite did not pass.

  `AppExpress.listen()` reaches `isPortAvailable()` and `killProcessOnPort()`,
  which loaded `net`, `child_process` and `util` with `await import(...)`. In the
  CJS build those compile to dynamic imports that Jest's VM cannot execute,
  so any suite calling `createTestApp()` failed with:

  ```
  TypeError: A dynamic import callback was invoked without --experimental-vm-modules
  ```

  Since `createTestApp()` is the documented way to test an ExpressoTS app — and
  the `application` template ships a spec that uses it — a freshly scaffolded
  project failed `npm test` out of the box. Present in 4.1.1 and 4.2.0.

  All three are Node built-ins with no reason to be lazy, and are now imported
  statically. Twelve of the fifteen example projects went from a fully failing
  suite to a fully passing one; all fifteen now pass.

  Worker bundles are unaffected: `micro()` no longer imports `AppExpress`, so it
  stays tree-shaken and `child_process` never reaches the edge build. Measured
  unchanged at 202 KiB gzipped.

- Updated dependencies
  - @expressots/core@4.2.1
  - @expressots/shared@4.2.1

## 4.2.0

### Minor Changes

- 1dab8bc: Serverless adapters: response fidelity, working lifecycle hooks, and a loud
  guard for body-parsing middleware.

  **Adapters accept a `MicroApp` directly.** `cloudflareAdapter(app)`,
  `vercelAdapter(app)` and `awsLambdaAdapter(app)` now unwrap `getApp()` as well
  as `getExpressApp()`. Passing a `MicroApp` previously handed Express an object
  that was not an Express app, failing deep inside the router rather than at the
  call site. `app.getApp()` keeps working.

  **Response fidelity (#948).**

  - Multiple `Set-Cookie` headers no longer collapse into one comma-joined value,
    which broke every cookie-based session. Cloudflare emits them via
    `Headers.append()`; Lambda emits them in `multiValueHeaders`.
  - `res.statusCode = 201` is honoured on Cloudflare. It was tracked in a closure
    only `res.status()` wrote to, so direct assignment — ordinary Express, and
    what several third-party middlewares do internally — was silently dropped.
  - 204/205/304 responses carry no body. Passing an empty Buffer is tolerated by
    workerd but throws under Node/undici, so a 204 endpoint passed in production
    and failed in its own Jest suite.

  **`setErrorHandler` and the RFC-7807 404 work on serverless targets (#950).**
  Both were installed inside `listen()`, which serverless adapters never call, so
  `setErrorHandler` type-checked and did nothing. `micro()` now finalizes its
  middleware stack on the first request, so hosting makes no difference.
  Registration is idempotent, and the handler is resolved at request time so
  `setErrorHandler` still takes effect if called late.

  **Body-parsing middleware fails loudly instead of at runtime (#951).**
  `micro()`'s auto-parsers stand down when a Cloudflare or Lambda adapter is
  attached, so the default `micro()` config now works on Workers without
  `autoParseJson: false`. Explicitly registering `express.json()`,
  `express.urlencoded()`, `express.text()`, `express.raw()`, `multer()` or
  `compression()` on those targets throws a named error at adapter construction —
  which in a Worker is module scope, so it surfaces at `wrangler dev` startup
  rather than as a 500 on every request.

  `vercelAdapter` is deliberately exempt from that guard: Vercel supplies a real
  Node request/response pair, so body parsers work there normally. Its error
  responses no longer leak `err.message` to the client, matching the other
  adapters.

  The Cloudflare scaffold drops the now-unnecessary `autoParseJson: false` line,
  and its README and `AGENTS.md` describe the constraint rather than the
  workaround.

- d9e96bb: Request fidelity on Cloudflare Workers, and Worker tests that run on workerd.

  **Binary and multipart bodies survive intact (#949).** The adapter read every
  body with `request.text()`, UTF-8 decoding arbitrary bytes — any invalid
  sequence became `U+FFFD` and the original was unrecoverable, silently. File
  uploads were impossible. Bodies are now read as bytes and only decoded when the
  content type is textual; anything else reaches `req.body` as a `Buffer`.
  `multipart/form-data` is parsed with the runtime's native `FormData`, with file
  parts exposed as `{ filename, contentType, size, data }`.

  **Duplicate and bracketed keys match Node (#949).** Query strings and
  urlencoded bodies now go through `qs`, the parser
  `express.urlencoded({ extended: true })` uses. Previously `?tag=a&tag=b` gave
  `{ tag: "b" }` on Workers and `{ tag: ["a","b"] }` on Node, so the same handler
  returned different data depending on where it was deployed. `qs` is already in
  the Worker bundle via Express, so this costs no bundle size.

  **Request bodies are capped (#949).** Bodies over 1 MiB are rejected with
  **413**, checked against `content-length` before reading. A Workers isolate has
  128 MB of memory and Cloudflare accepts bodies up to 100 MB, so an unbounded
  read was an availability hazard. Configure with
  `cloudflareAdapter(app, { maxBodySize })`; `0` disables it.

  **Cloudflare scaffolds test on workerd, not Node (#952).** The target now
  generates Vitest with `@cloudflare/vitest-pool-workers` instead of Jest, plus a
  `vitest.config.mts` pointed at `wrangler.toml`, and specs that drive the Worker
  through `SELF.fetch()`. Node-hosted tests were wrong in both directions:
  `undici` omits `content-length`, so Express body middleware short-circuited and
  a Worker that failed every request in production tested green; and `undici`
  rejects a 204 response body that workerd accepts, so a correct endpoint failed
  its own suite. The generated `tsconfig.json` moves to
  `module: esnext` / `moduleResolution: bundler`, which a Workers project wants
  anyway and which Node10 resolution could not provide.

  **CLI: `expressots new` no longer crashes in a narrow terminal (#955).**
  `centerText` passed a negative count to `" ".repeat()`, throwing a `RangeError`
  _after_ the scaffold had completed and reported success — leaving a working
  project alongside a stack trace and a non-zero exit code.

  **Build: `turbo run build test` no longer races (#956).** The `test` task
  declared only `^build` (upstream packages), so `@expressots/cli`'s tests could
  spawn `bin/cli.js` while its own build was deleting that directory.

- Cloudflare workers + small fixes on adapter

### Patch Changes

- f4906bb: Add Cloudflare Workers as a scaffold target for ExpressoTS micro projects,
  including Wrangler configuration, runtime-aware documentation, and Worker
  handler tests. The target is selectable both with `--target cloudflare` and
  from the interactive `expressots new` wizard when the micro template is
  chosen.

  Harden Cloudflare request-body handling and keep path-alias registration
  compatible with bundled ESM output.

  Cloudflare adapter request bodies are now parsed according to their content
  type. JSON and URL-encoded bodies remain structured values, while text and
  requests without a content type are passed to handlers as strings.

  Partially addresses #945. Thanks @xgame92 for the contribution.

- Updated dependencies [f4906bb]
- Updated dependencies
  - @expressots/core@4.2.0
  - @expressots/shared@4.2.0

## 4.1.1

### Patch Changes

- Readme tags update
- Updated dependencies
  - @expressots/core@4.1.1
  - @expressots/shared@4.1.1

## 4.1.0

### Minor Changes

- Project monorepo & small fixes

### Patch Changes

- Updated dependencies
  - @expressots/core@4.1.0
  - @expressots/shared@4.1.0

## [4.0.0](https://github.com/expressots/adapter-express/compare/4.0.0-preview.3.4...v4.0.0) (2026-07-16)

Stable release. Production hardening pass on top of preview.3.4.

### Breaking Changes

- **removed:** the orphan `ApplicationBase` abstract class (it was never wired into `AppExpress`).
- **engines:** minimum Node.js is now 20.19.0.

### Features

- **exports:** `PARAMETER_TYPE` is now exported from the package barrel (required by the public `params()` helper).

### Bug Fixes

- **micro-api:** remaining unconditional `console.log` calls in the RabbitMQ consumer and service-discovery paths are now gated behind the per-module debug flags.
- **docs:** README quick-start rewritten to the real `AppExpress` + `bootstrap` API (previous example imported a non-existent `ExpressAdapter`).

### Build System

- TypeScript 7-clean configs: `module`/`moduleResolution` `node16`, ES2022 target, explicit `rootDir`. Toolchain remains TypeScript 5.x.
- `sideEffects` declared for the seven reflect-metadata-importing modules; `CHANGELOG.md` ships in the tarball; the `prepublish` pack step is gone.
- published manifest is stripped of dev-only fields by `release:prepare`.

### Notes

- The `micro-api` module (gateway, service-mesh, serverless, queue) remains preview quality in 4.0.0.

## [4.0.0-preview.3.4](https://github.com/expressots/adapter-express/compare/4.0.0-preview.3.3...4.0.0-preview.3.4) (2026-06-13)

### Features

- **studio:** Studio integration now collects route schemas, so ExpressoTS Studio can display request and response shapes for registered routes ([5ced27d](https://github.com/expressots/adapter-express/commit/5ced27d)).

### Bug Fixes

- **deps:** replaced local `file:` dependency references with registry semver ranges so fresh installs from npm resolve `@expressots/core` and `@expressots/shared` correctly ([6d3c438](https://github.com/expressots/adapter-express/commit/6d3c438)).

### Notes

- The `micro-api` module (gateway, service-mesh, serverless, queue) is preview quality: its APIs may change and it is not yet covered by the test suite.

## [4.0.0-preview.3.3](https://github.com/expressots/adapter-express/compare/4.0.0-preview.3.2...4.0.0-preview.3.3) (2026-06-10)

- Republish of preview.3.2 with refreshed package metadata; no source changes.

## [4.0.0-preview.3.2](https://github.com/expressots/adapter-express/compare/4.0.0-preview.3.1...4.0.0-preview.3.2) (2026-06-06)

- Republish of preview.3.1 to correct the published artifact; no source changes.

## [4.0.0-preview.3.1](https://github.com/expressots/adapter-express/compare/4.0.0-preview.3...4.0.0-preview.3.1) (2026-06-06)

### Code Refactoring

- **shutdown:** graceful shutdown now logs through the framework logger (`logger.info` / `logger.error`) instead of `console.log`, and stdout/stderr are flushed before the process exits so shutdown messages are not lost ([531df90](https://github.com/expressots/adapter-express/commit/531df90)).
- styling pass across the codebase ([8b642dd](https://github.com/expressots/adapter-express/commit/8b642dd)).

### Chores

- updated linting configuration and commit hooks ([e75fb76](https://github.com/expressots/adapter-express/commit/e75fb76)).

## [4.0.0-preview.3](https://github.com/expressots/adapter-express/compare/3.0.0...4.0.0-preview.3) (2026-05-25)

Part of the ExpressoTS **v4.0.0 preview bundle**. See the [v4.0.0 release notes](https://expresso-ts.com/docs/4.0.0/prologue/release) and the [upgrade guide](https://expresso-ts.com/docs/4.0.0/prologue/upgrade_guide) for the full picture.

### Features

- **Express 5:** upgraded to Express `^5.1.0` and `@types/express@^5`. Route registration uses `app.use(handler)` for the global HttpContext middleware (was `app.all("*", ...)`) so we are forward-compatible with `path-to-regexp` v8.
- **AppExpress lifecycle:** `globalConfiguration`, `configureServices`, `postServerInitialization`, `serverShutdown` hooks fully wired with async support; `setGlobalRoutePrefix`, `setBanner({ style, showMetrics })`, `isDevelopment()`, `getPort()` helpers.
- **systems setup helpers:** `setupInterceptorsForExpress`, `setupEventSystemForExpress`, `setupLazyLoadingForExpress`, `setupAuthorizationForExpress` — one-call wiring for the new core subsystems with consistent return-shape diagnostics (`interceptorsRegistered`, `handlersDiscovered`, `lazyModulesCount`, `routeMappings`, ...).
- **`micro()` API:** single-file Express apps with auto-response serialisation, optional global route prefix, environment-aware banner, and `setErrorHandler`.
- **serverless adapters:** `awsLambdaAdapter`, `vercelAdapter`, `cloudflareAdapter` — same code runs locally and on the target platform with binary content-type and base64 handling.
- **microservices primitives:** `CircuitBreaker`, `ServiceDiscovery` (static + dynamic), `ServiceClient` (timeouts, retries, circuit-breaker integration), `ServiceProxy` via `createProxy` with `pathRewrite` / `changeOrigin` / `onError`.
- **content negotiation runtime + decorators:** `@Accept`, `@Consumes`, `@Produces`, `StreamResponse` decorators; `addContentNegotiation` middleware factory with `XmlOptions`, `CsvOptions`, `YamlOptions`, quality-value support, lazy formatter loading; built-in JSON / XML / CSV / YAML / Text formatters.
- **route constraints + API versioning:** `@Version` decorator, `Patterns` route-constraint catalogue (`NUMERIC_ID`, `UUID`, `SLUG`, `ALPHA`, `ALPHANUMERIC`, `ANY_PATH`), URL / header / query versioning helpers.
- **smart validation runtime:** `Middleware.addValidation({ smartDetection, autoDetection, errorFormat })`.
- **request logging middleware:** `createRequestLoggingMiddleware(logger, { verbosity, logBody, logHeaders, slowRequestThreshold, requestIdHeader, correlationIdHeader })`.
- **route, body, query, params, header decorators:** `@Get/@Post/@Put/@Delete/@Patch`, `@body`, `@query`, `@param`, `@headers`.
- **exception filter middleware:** `Middleware.setErrorHandler({ showStackTrace, enableExceptionFilters })`.
- **studio agent integration:** `@expressots/studio-agent` is an optional peer dependency: adapter-express dynamically imports it only when `NODE_ENV=development` and the package is installed; production deployments pay zero runtime cost. Detection uses a dynamic `import()`, which works in both CJS and ESM consumers.
- **body parsing:** JSON and urlencoded body parsing is Express 5 native via the core middleware (`express.json()` / `express.urlencoded()`); the adapter does not depend on the standalone `body-parser` package.

### Bug Fixes

- **import-time stdio:** importing `@expressots/adapter-express` no longer mutates `process.stdout.write`, `process.stderr.write`, or `console.*`. Banner-first log buffering is now opt-in: `bootstrap()` activates it before app construction, the `AppExpress` constructor is a safety net, and `micro()` keeps disabling it on entry. Test harnesses, type-only consumers, and IDE tooling that import the module without booting an app see normal stdio. (Regression test: `application-express.early.spec/no-import-side-effects.early.spec.ts`.)
- **runtime dep classification:** `@expressots/core` and `@expressots/shared` are now declared in `dependencies` (previously misclassified as `devDependencies`). Fresh `npm install @expressots/adapter-express` no longer throws `Cannot find module '@expressots/core'`.
- `setupAuthorizationForExpress` signature corrected to `(container, config?, middleware?, authProvider?)` so the auth provider is passed as the fourth argument rather than inside the config object.

### Breaking Changes

- **Express 5** is now required. Most apps need no changes; review the [Express 5 migration guide](https://expressjs.com/en/guide/migrating-5.html) if you used `req.param()`, `app.del()`, or path patterns like `:foo?` / `:foo*`.
- All `AppExpress` lifecycle methods are now async; `await` them or rely on the bootstrap pipeline to drive them.
- `getHttpServer()` now returns an `http.Server` instance (was `AppExpress` in v3).
- `server.listen(0)` now resolves to a randomly assigned port and the actual port is observable via `getHttpServer().address()`.

## [3.0.0](https://github.com/expressots/adapter-express/compare/3.0.0-beta.3...3.0.0) (2024-12-04)

### Code Refactoring

- app express class with async methods ([5c9ea2b](https://github.com/expressots/adapter-express/commit/5c9ea2b6cac9fa6455d140c0d0ce052712fa8251))
- return http server on getHttp instead of app express ([e6646de](https://github.com/expressots/adapter-express/commit/e6646de4e76e0824f2365695fa936975553796d4))
- server listen accept 0 to set random port ([7a97cf1](https://github.com/expressots/adapter-express/commit/7a97cf1d769acb0b7cbcba651aea49137310aa76))
- update getHttpServer method to return http.Server instance ([98985e8](https://github.com/expressots/adapter-express/commit/98985e841d608c2f17a09cb88ef50462c5a3d066))

### Tests

- update tests for globalConfiguration, isDevelopment, getHttpServer, serverShutdown ([17b7d92](https://github.com/expressots/adapter-express/commit/17b7d92e87f4ad0d14a386e8351c723e1392a5c3))

## [3.0.0-beta.4.2](https://github.com/expressots/adapter-express/compare/3.0.0-beta.3...3.0.0) (2024-12-03)

### Code Refactoring

- app express class with async methods ([5c9ea2b](https://github.com/expressots/adapter-express/commit/5c9ea2b6cac9fa6455d140c0d0ce052712fa8251))
- return http server on getHttp instead of app express ([e6646de](https://github.com/expressots/adapter-express/commit/e6646de4e76e0824f2365695fa936975553796d4))
- server listen accept 0 to set random port ([7a97cf1](https://github.com/expressots/adapter-express/commit/7a97cf1d769acb0b7cbcba651aea49137310aa76))
- update getHttpServer method to return http.Server instance ([98985e8](https://github.com/expressots/adapter-express/commit/98985e841d608c2f17a09cb88ef50462c5a3d066))

### Tests

- update tests for globalConfiguration, isDevelopment, getHttpServer, serverShutdown ([17b7d92](https://github.com/expressots/adapter-express/commit/17b7d92e87f4ad0d14a386e8351c723e1392a5c3))

## [3.0.0-beta.4.1](https://github.com/expressots/adapter-express/compare/3.0.0-beta.3...3.0.0) (2024-12-03)

### Code Refactoring

- app express class with async methods ([5c9ea2b](https://github.com/expressots/adapter-express/commit/5c9ea2b6cac9fa6455d140c0d0ce052712fa8251))
- server listen accept 0 to set random port ([7a97cf1](https://github.com/expressots/adapter-express/commit/7a97cf1d769acb0b7cbcba651aea49137310aa76))

### Tests

- update tests for globalConfiguration, isDevelopment, getHttpServer, serverShutdown ([17b7d92](https://github.com/expressots/adapter-express/commit/17b7d92e87f4ad0d14a386e8351c723e1392a5c3))

## [3.0.0-beta.4](https://github.com/expressots/adapter-express/compare/3.0.0-beta.3...3.0.0) (2024-12-03)

### Code Refactoring

- app express class with async methods ([5c9ea2b](https://github.com/expressots/adapter-express/commit/5c9ea2b6cac9fa6455d140c0d0ce052712fa8251))

### Tests

- update tests for globalConfiguration, isDevelopment, getHttpServer, serverShutdown ([17b7d92](https://github.com/expressots/adapter-express/commit/17b7d92e87f4ad0d14a386e8351c723e1392a5c3))

## [3.0.0-beta.3](https://github.com/expressots/adapter-express/compare/3.0.0-beta.2...3.0.0) (2024-11-28)

### Features

- create server instance http and add close method for graceful shutdown ([be16011](https://github.com/expressots/adapter-express/commit/be16011f4686ce513bc254b8db9ca8abe2d79324))

### Bug Fixes

- update error message in getHttpServer method for clarity ([dc4f5a3](https://github.com/expressots/adapter-express/commit/dc4f5a30322e00efa74283445d1d46fabb61ffe1))
- update middleware path handling to include global prefix ([b7bffc5](https://github.com/expressots/adapter-express/commit/b7bffc5d2217ace1097ee7ef28dc28176de8e256))

### Tests

- add unit tests for serverShutdown and setGlobalRoutePrefix methods ([2c1ad63](https://github.com/expressots/adapter-express/commit/2c1ad633f33374d09c3b8ea2b004cdc94f207da7))

## [3.0.0-beta.2](https://github.com/expressots/adapter-express/compare/3.0.0-beta.1...3.0.0) (2024-11-24)

### Features

- add getHttpServer method and update listen method to return a promise ([82895c2](https://github.com/expressots/adapter-express/commit/82895c279c6103c7e96ee01810030d656142d509))
- add unit tests for various utility functions and application lifecycle methods ([d3d91b0](https://github.com/expressots/adapter-express/commit/d3d91b05205460eac1399c991dd25b06d942d93d))
- add unit tests IOC container addScoped, addSingleton, addTransient, get ([e3028fa](https://github.com/expressots/adapter-express/commit/e3028fa3bd7e0c57835dbd200f0621d3a9a27a1e))
- implement Express Micro API adapter with route management and IoC container ([1720378](https://github.com/expressots/adapter-express/commit/1720378011603b1d0b8806e92f6b469067be577a))

### Bug Fixes

- exclude dependency injection files from coverage collection ([e8fdd90](https://github.com/expressots/adapter-express/commit/e8fdd908258b83f35d1121c1000b45039f6fd960))
- update @expressots/core dependency version to use semantic versioning ([2130e4d](https://github.com/expressots/adapter-express/commit/2130e4d850c35ad35855c7def32fb86ddeffca64))

### Code Refactoring

- clean up whitespace and formatting in various test files ([5be0404](https://github.com/expressots/adapter-express/commit/5be0404cec12363d40a1181c7209527369422cf3))

## [3.0.0-beta.1](https://github.com/expressots/adapter-express/compare/1.8.2...3.0.0) (2024-11-18)

### Features

- add container interface and remove inversify and binding deps ([0b8c17b](https://github.com/expressots/adapter-express/commit/0b8c17b007373f82224dfd7a43b9a2a16790edbd))
- add env configuration load from expressots.config ([ec6e476](https://github.com/expressots/adapter-express/commit/ec6e476c10a3d51d1c69221fe7dd60d93985cfd4))
- add express dependency version 4.21.1 to package.json ([793b48c](https://github.com/expressots/adapter-express/commit/793b48c60ec34f92ab9d5518e622e3d904875dbd))
- add global config method and env variables ([d688a83](https://github.com/expressots/adapter-express/commit/d688a8352ebf7726ba19a158be1ac4e6b9282a41))
- add global configuration method and enhance listen interface ([7447934](https://github.com/expressots/adapter-express/commit/74479347074e9644483a8057d042f92e9de4dc87))
- add logging for NO_CONTROLLERS_FOUND error in express-utils ([1c76dc8](https://github.com/expressots/adapter-express/commit/1c76dc899f22805e4da57359c501279bbeef0b6e))
- add unit tests for BaseMiddleware and Http decorators, update .gitignore and package.json ([532b891](https://github.com/expressots/adapter-express/commit/532b891698e295568f8be858d2e9208acc58277e))
- enhance application-express interfaces and refactor container configuration ([e1f55fe](https://github.com/expressots/adapter-express/commit/e1f55fe24c99c030e8fa29069b0cb152d8370fac))
- enhance HttpStatusCodeMiddleware to accept globalPrefix for path handling ([a568598](https://github.com/expressots/adapter-express/commit/a5685980d98c45e9d36a62ba71538379dfbda6d2))
- integrate RenderEngine from @expressots/shared and remove deprecated types ([a2a22f9](https://github.com/expressots/adapter-express/commit/a2a22f916cd4343323b9f19b4743a77d4cf06f12))
- migrate from Vitest to Jest for testing framework and update configuration files ([e76eb30](https://github.com/expressots/adapter-express/commit/e76eb30167dcb14fa1fe5123ea5b99cfa0e2d324))

### Bug Fixes

- correct formatting in IWebServerPublic and AppExpress documentation ([04fd0f0](https://github.com/expressots/adapter-express/commit/04fd0f03e58b7b3d0c7f7593af33c56e3fcc1000))
- format NO_CONTROLLERS_FOUND message for consistency ([dcd24cb](https://github.com/expressots/adapter-express/commit/dcd24cb5c018924b69b5c2c949159882fb477918))
- set default port to 3000 if not provided in application-express ([0607f57](https://github.com/expressots/adapter-express/commit/0607f57ebe723efd9b14ab49ca3c16a47486e94e))
- update version and refine no controllers found message ([d4eb6a7](https://github.com/expressots/adapter-express/commit/d4eb6a75ae4d75bf63deda03bace766b17286e64))

### Code Refactoring

- adjust and rename public apis ([b69e212](https://github.com/expressots/adapter-express/commit/b69e212c76bc51b51ce5a8a95b99a1bb2dbba13d))
- change to IConsoleMessage the Console ([56311e6](https://github.com/expressots/adapter-express/commit/56311e684a3da4ea7c5742fbb90e2d75a7890b7e))
- clean up imports and formatting in application-express files ([c24233a](https://github.com/expressots/adapter-express/commit/c24233ab0af19bfa80e71d6c86c05cc33f099503))
- environment optional via enum, string and undefined ([b1ea563](https://github.com/expressots/adapter-express/commit/b1ea563146e2497e8b184f9211b8bb6724b321cd))
- partial env config load ([4fca6cc](https://github.com/expressots/adapter-express/commit/4fca6cc1db6e597e379266ec256a6dee84696216))
- remove provide decor for items not in container ([42f762c](https://github.com/expressots/adapter-express/commit/42f762cd51f028a0472982fea575f4e45562b174))
- update IWebServer interface and improve doc for public API methods ([e123d43](https://github.com/expressots/adapter-express/commit/e123d435b281c4a5bf7691c528a68ea1bc8ab80d))

### Tests

- add test for server environment ([0c76de1](https://github.com/expressots/adapter-express/commit/0c76de1bd5f985ede154faf592d0bf0dc6fc5e4f))

## [1.8.2](https://github.com/expressots/adapter-express/compare/1.8.1...1.8.2) (2024-08-31)

### Bug Fixes

- fileupload req and res retrieval ([1bf2465](https://github.com/expressots/adapter-express/commit/1bf246585f3280220f9da96b00f1780f6fe0169d)), closes [#113](https://github.com/expressots/adapter-express/issues/113)

### Code Refactoring

- file upload type validation & args res, req optional ([9ae3af4](https://github.com/expressots/adapter-express/commit/9ae3af4c58b2ee2c3c5d89dcc93101b092299b3a))

## [1.8.1](https://github.com/expressots/adapter-express/compare/1.8.0...1.8.1) (2024-08-21)

### Bug Fixes

- remove server env export & update core deps ([38e1afd](https://github.com/expressots/adapter-express/commit/38e1afddbfc5f47cb9e65c3ed560f8a551ff2172))

## [1.8.0](https://github.com/expressots/adapter-express/compare/1.7.0...1.8.0) (2024-08-13)

### Features

- add expressots middleware in decorators ([055ead9](https://github.com/expressots/adapter-express/commit/055ead94334dd5ea735ddf04a16a322d56d566cc))
- add FileUpload decorator ([a4f62b1](https://github.com/expressots/adapter-express/commit/a4f62b1cd377625c55218069599a7a262493e3f5))

### Bug Fixes

- adjust error msgs and package resolver ([34a0fcd](https://github.com/expressots/adapter-express/commit/34a0fcde6e637130e328733f48130408fa881a67))
- adjust isExpressoMiddleware function param types ([edc0888](https://github.com/expressots/adapter-express/commit/edc0888489df4c9f33a5b97af0820ce8f90904e9))
- return message ([32d656e](https://github.com/expressots/adapter-express/commit/32d656ec2b05a807599e428c9bd0389849c2165d))

### Code Refactoring

- bump expresso core deps & remove husky deprecated code ([a9b243f](https://github.com/expressots/adapter-express/commit/a9b243fd35b877c839da2871401574cf30db808e))
- httpMethod to Method decorator ([5e853a0](https://github.com/expressots/adapter-express/commit/5e853a04358430e9e6f658bf0d0b68b7e2708a24))
- remove unnecessary comments ([72c4a15](https://github.com/expressots/adapter-express/commit/72c4a157055fffdfbaad19a69ea124ca0eb7fa13))

## [1.7.0](https://github.com/expressots/adapter-express/compare/1.6.0...1.7.0) (2024-07-23)

### Features

- add @Render decorator ([522d6e2](https://github.com/expressots/adapter-express/commit/522d6e27163b1ec638a9d5328fb3bf5f81054c5c))
- add pug engine support ([a879f96](https://github.com/expressots/adapter-express/commit/a879f9642dccd74a49b9188a25fcd1bbf30eb8ba))
- bump husky from 9.0.11 to 9.1.1 ([7c1678a](https://github.com/expressots/adapter-express/commit/7c1678abf4a78e52483fff190524c5658dba1100))
- bump vite from 5.3.3 to 5.3.4 ([86f51a3](https://github.com/expressots/adapter-express/commit/86f51a3f5f920fcc7a760730e877ae830fa574e5))

### Bug Fixes

- add options to ejs and hbs support ([b52ce5c](https://github.com/expressots/adapter-express/commit/b52ce5c3860ea7d859534d96cee030dbc4ffc19c))

## [1.6.0](https://github.com/expressots/adapter-express/compare/1.5.0...1.6.0) (2024-07-17)

### Features

- add render support for EJS and HBS ([8618655](https://github.com/expressots/adapter-express/commit/861865564bcdb2d90d7a083bf19f76918e810744))
- adjust version of core package ([a699bd4](https://github.com/expressots/adapter-express/commit/a699bd4e24fd86474f2c678798abcdd311bce0f1))
- bump @types/node from 20.14.9 to 20.14.10 ([9a1291b](https://github.com/expressots/adapter-express/commit/9a1291b7c5174d68e079f2b46b0cd140cf4332c1))
- bump @typescript-eslint/eslint-plugin from 7.15.0 to 7.16.1 ([e7d3c9a](https://github.com/expressots/adapter-express/commit/e7d3c9aea3e260417af7a77694e0c0511e0307b7))
- bump @typescript-eslint/parser from 7.15.0 to 7.16.1 ([2a99945](https://github.com/expressots/adapter-express/commit/2a99945f749015301b7e53d9bbfa151aa9adb0f6))
- bump prettier from 3.3.2 to 3.3.3 ([d7de72a](https://github.com/expressots/adapter-express/commit/d7de72a87b8ca503ff37d6ce0974ceb53af51dfe))
- bump release-it from 17.4.1 to 17.6.0 ([c36aeb6](https://github.com/expressots/adapter-express/commit/c36aeb6a51e446bb3757421fe613fd3202dfaf16))
- bump typescript from 5.2.2 to 5.5.3 ([53f9f96](https://github.com/expressots/adapter-express/commit/53f9f96f65d2b4652126f7f42c2b9774f0db7328))
- bump vitest and @vitest/coverage-v8 ([b2dae7e](https://github.com/expressots/adapter-express/commit/b2dae7e4e247e288a5fe8fefe135e47925b2f122))
- bump vitest and @vitest/coverage-v8 ([b3221eb](https://github.com/expressots/adapter-express/commit/b3221eba32cc85e304fef1cb98389dcae0566c24))
- linter adjust ([e43d222](https://github.com/expressots/adapter-express/commit/e43d2221ec3f869d60dc2b967ab325e3aaecc97b))

### Bug Fixes

- bump node version 18.18 and removed deprecated install in husky ([778ed79](https://github.com/expressots/adapter-express/commit/778ed79c3595fd239656d8182623635a8fff16d0))

## [1.5.0](https://github.com/expressots/adapter-express/compare/1.4.0...1.5.0) (2024-06-11)

### Features

- bump @commitlint/config-conventional from 17.7.0 to 19.2.2 ([c4db260](https://github.com/expressots/adapter-express/commit/c4db260694b492e5744dc7c59ce4edae23053ec8))
- bump @release-it/conventional-changelog from 7.0.1 to 7.0.2 ([d063fd9](https://github.com/expressots/adapter-express/commit/d063fd9ff2b405eb69197b70cad72334d814b6bf))
- bump eslint-config-prettier from 9.0.0 to 9.1.0 ([20ca753](https://github.com/expressots/adapter-express/commit/20ca753e4297889506af98e6caa5b1f374aded59))
- bump husky from 8.0.3 to 9.0.11 ([8cb065e](https://github.com/expressots/adapter-express/commit/8cb065e49e209b2a6ab56d07a712df30596350ca))
- bump prettier from 3.0.3 to 3.3.1 ([872c7ba](https://github.com/expressots/adapter-express/commit/872c7ba7072c1cfb36a7efe74be0b41f6aea541b))
- bump prettier from 3.3.1 to 3.3.2 ([5edd349](https://github.com/expressots/adapter-express/commit/5edd3490f1a6fa48a65694a9c146c2ec69a264d3))
- bump release-it from 16.1.5 to 16.3.0 ([5febf25](https://github.com/expressots/adapter-express/commit/5febf2517dec9857d59ec189829262dafcc63fbd))

### Bug Fixes

- decorator method case confict fix ([cdf0fbd](https://github.com/expressots/adapter-express/commit/cdf0fbd6c864a0e538372dc102664538112f0e30))
- init commit ([55359bf](https://github.com/expressots/adapter-express/commit/55359bf31acfdf0186f6916cd0dc1897d1f24cd2))
- patch issue where not using http decorator shows incorrect code ([975e451](https://github.com/expressots/adapter-express/commit/975e45112181088bcb9d8f1487e8272deb49d3df))
- remove comments and logs for prod build ([cd0151b](https://github.com/expressots/adapter-express/commit/cd0151be92f1cb73b6040a72db6d4f1268ae6cfc))
- remove unused method param in find param pattern ([fd40872](https://github.com/expressots/adapter-express/commit/fd4087276672a6b3c34563736892e4065a497bfa))

### Code Refactoring

- without and with decor in the same route conflict ([469f65e](https://github.com/expressots/adapter-express/commit/469f65e9248aefe5db084608684ca211204c2f5b))

## [1.4.0](https://github.com/expressots/adapter-express/compare/1.3.0...1.4.0) (2024-06-07)

### Features

- Add http code decorator ([f0f6e0a](https://github.com/expressots/adapter-express/commit/f0f6e0aa034636d7df67d5f1cef83adb6a3af8bc))
- add vitest and setup codecov in the ci ([14fd527](https://github.com/expressots/adapter-express/commit/14fd527a097d981778f2b3ba2a68effb68865d8f))
- adjust doc, update metadata const for http decorator ([773f297](https://github.com/expressots/adapter-express/commit/773f297fee340b5d8de6a134454425328ddbbc03))
- dev-http decorator changes ([8088f5c](https://github.com/expressots/adapter-express/commit/8088f5c2ef391abbe33d1e8750bef9a6fe34f699))
- fix issues where decorator does not function properly when used multiple times in same file ([919815f](https://github.com/expressots/adapter-express/commit/919815f4f1232f9a319ed887a99f8c214b40341d))

### Bug Fixes

- build shield workflow status ([3e5d6c8](https://github.com/expressots/adapter-express/commit/3e5d6c814cb5ed71cfa7a4f5e65f77ad359671f6))
- code coverage upload path ([aef20eb](https://github.com/expressots/adapter-express/commit/aef20eb2767506e7d9c7773233727c96cb5ca9b7))
- remove codesee ci config ([043c423](https://github.com/expressots/adapter-express/commit/043c423c52d00c814c6357c1e7f6ed7caed3b2ac))
- remove the decorator incorrect call in the library due mismatch on tsconfig ([58dbb52](https://github.com/expressots/adapter-express/commit/58dbb5258a7c2155dd34b1841dbfbe15884f4e21))

### Code Refactoring

- readme badges npm, coverage and build added ([d643acd](https://github.com/expressots/adapter-express/commit/d643acde38df4866155a0164f08c2d7f0261c705))

## [1.3.0](https://github.com/expressots/adapter-express/compare/1.2.2...1.3.0) (2024-04-26)

### Features

- returns httpServer for e2e testing with supertest ([97999fb](https://github.com/expressots/adapter-express/commit/97999fbc7ac977e47caf023d7541e588ef50d548))

## [1.2.2](https://github.com/expressots/adapter-express/compare/1.2.1...1.2.2) (2024-04-25)

### Bug Fixes

- validate parameter types in param decorator by default ([b7a8657](https://github.com/expressots/adapter-express/commit/b7a8657598ce51a6fa44c3a388d38106b47ad70d))

## [1.2.1](https://github.com/expressots/adapter-express/compare/1.2.0...1.2.1) (2024-04-04)

### Code Refactoring

- adapter expressto to be used in AppFactory ([239501e](https://github.com/expressots/adapter-express/commit/239501e41bfd98ecc0893a50c34de58dd8914d9e))
- rename items for standardization and improve doc ([2e691d5](https://github.com/expressots/adapter-express/commit/2e691d50731e8d4d689fe4b4420daab8ba2f5803))

## [1.2.0](https://github.com/expressots/adapter-express/compare/1.1.1...1.2.0) (2024-3-5)

### Features

- add expressots middleware support ([809f148](https://github.com/expressots/adapter-express/commit/809f148a2b9a6bb0aa41f231595b3a4c394574ee))
- bump @commitlint/cli from 17.8.1 to 18.0.0 ([15fbb1a](https://github.com/expressots/adapter-express/commit/15fbb1a84c758df25b60f2a893fd44829db3c0dc))
- fix middleware binding to constructor ([3a6f7dc](https://github.com/expressots/adapter-express/commit/3a6f7dca40889133b09630582c775156392c4fd7))
- fix path call on expresso middleware ([934ae17](https://github.com/expressots/adapter-express/commit/934ae17110489315536e28b71cde24f5f18d88dc))

## [1.1.1](https://github.com/expressots/adapter-express/compare/1.1.0...1.1.1) (2023-10-10)

### Bug Fixes

- add global prefix on opinionated ([d9d5a06](https://github.com/expressots/adapter-express/commit/d9d5a0669241ed14541a1452aa0deaa12c1109b4))
- add global route prefix for both templates ([046fd2c](https://github.com/expressots/adapter-express/commit/046fd2c2e2c5beacf9602f929b223713d48e8b9c))
- adjust build pipeline ([4f164a2](https://github.com/expressots/adapter-express/commit/4f164a2f6ee5c23512a8e6643b90a74891ec52c4))
- adjust build script and remove esm build option ([b35af7b](https://github.com/expressots/adapter-express/commit/b35af7b9ea91935572920314eddc8f5258bca4bc))
- path in codeql analysis report ([035aa16](https://github.com/expressots/adapter-express/commit/035aa16a9d62de8d7e2b39bae052d8d5499799da))

## 1.1.0 (2023-09-21)

### Features

- add express as an adapter ([2870790](https://github.com/expressots/adapter-express/commit/28707900882422d0f882e5e18c9bf01457e5640d))
- add expressjs adapter ([263d12d](https://github.com/expressots/adapter-express/commit/263d12dce314cc4125a0f5b14eaa0b5e171f165f))
- add peer dependency @expressots/core ([7e8ec24](https://github.com/expressots/adapter-express/commit/7e8ec240fe5caf72a0c371ba317c0d0f52898571))

### Bug Fixes

- add dev 0 package version ([748b62a](https://github.com/expressots/adapter-express/commit/748b62ad101ed6efe4454f9a9f0d684f1118dec6))
- add dev version ([31baee3](https://github.com/expressots/adapter-express/commit/31baee3e7dd578e14fbc6e1e11eb88ae939e1d28))
- consume new middlewareConfig base ([bed7b4a](https://github.com/expressots/adapter-express/commit/bed7b4ae682a8c8d55c705e5d2f9b40b136e2af1))
- expose controller interface ([468818f](https://github.com/expressots/adapter-express/commit/468818fec78e06392cb6024cb4b257edebfd8d38))
- signature to [@core-v2](https://github.com/core-v2).2 ([4fb5c58](https://github.com/expressots/adapter-express/commit/4fb5c58aa4f011c3aa97803ebc8a80ae72d5b56d))
- update [@core](https://github.com/core) dependency to altest ([0138609](https://github.com/expressots/adapter-express/commit/01386093f6116e4731270fd17a1250b564387c56))
- update peer dependecy for [@core](https://github.com/core) ([16a01f3](https://github.com/expressots/adapter-express/commit/16a01f353f3285a68a2038ceb40b6498c64c5a34))

## 0.0.1 (2023-09-05)

### Bug Fixes

- testing commitlint ([0e78653](https://github.com/expressots/<<repo_name>>/commit/0e786539402f69fdca3fe5b684d850e523db7698))
