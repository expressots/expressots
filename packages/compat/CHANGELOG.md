# @expressots/compat

## 5.1.0

### Minor Changes

- Release v5.1.0

### Patch Changes

- Updated dependencies
  - @expressots/shared@5.1.0

## 5.0.1

### Patch Changes

- fcb8657: - `@OnEvent(Event, { priority: 0 })` runs before priority 1. It ran as if it had none, which is 100.
- b633f15: - `addContentNegotiation()`: data that the framework's own XML, YAML or CSV formatter cannot write, such as an entity that contains itself and has a `toJSON()`, is sent as JSON again. It was a 500, also for a browser. A formatter of the application or a `transform` that throws stays a 500, and so does CSV with `fields`.
  - A promise of a middleware that rejects with `"route"` or `"router"` is an error now inside `use()`, `when()`, `addConditional()` and `MiddlewareProfiler.wrap()`, like any other value. It counted as "go on". `next("route")` stays what it is in Express.
- 77c4ccb: - `InMemoryDBProvider` can be registered with `Provider.register(InMemoryDBProvider, Scope.Singleton)` and injected, and a repository can extend its `BaseRepository`, as the documentation shows. Both ended in EXP1002: the classes were not injectable.
- b18cb06: - The comment on `Middleware.render()` names the engines that exist: EJS, Pug, Handlebars and React. `llms.txt` says how a `@StreamResponse()` route sends its stream, and that an upload handler of the application beside one on a route is named at the start.
- a6836b9: The description of `createTestApp()` says that `rateLimit()` counts from zero for each test application of v5.
- f0cad4b: - An application with views runs under Jest without `NODE_OPTIONS=--experimental-vm-modules`.
  - React components render through `@Render()` and `res.render()`. A component gets the data of the call only, without `app.locals` and `res.locals`, because the page carries that data to the browser.
  - `renderStream()` with React sends the page. Before, it ended the process. When a component throws, the error is logged and the connection is closed; when it throws inside `<Suspense>`, the rest of the page is sent.
- 4eaaa88: - Handlebars: the partials are read when the application starts. Before, the first `render()` of the render service could miss them.
  - `cache: "auto"` caches the views of the render service in production, as it says. It never did with EJS.
  - A changed React view shows outside production without a restart. In a CommonJS project, so does a component that it loads, when `chokidar` is installed.
  - `renderStream()` of the React adapter: a page that fails before it is piped ends its answer too.
  - The detection of the engine passes over Vue and Svelte, which have no engine, when it finds another one, and says so. When it finds no other, the start fails as before, and the error names the engines there are.
  - `streaming`, `preload` and `layoutsDir` have no effect. A warning at the start says so when one is turned on.
- Release v5.0.1
- 173805d: - `this.Middleware.static({ spa: true })`: the index file no longer answers in place of a controller's route. It is for a GET or HEAD request that accepts HTML and that neither a file nor a route answers, and only below `prefix`. Everything else gets the 404: another method, a client that prefers JSON (axios does by default), and a path outside `prefix`. Each prefix can have an index file of its own. It needs `@expressots/adapter-express` of the same release.
  - A validated body that was not sent is checked like an empty one: the 400 names the fields that are missing, and a DTO whose properties are all optional passes. `ValidateDTO` answered 500, `@validatedBody()` a 400 with "Validation failed unexpectedly". A list, a string or `null` in place of an object is named in the 400 too.
  - Problem documents: the `type` of an unexpected error is the one of its status. An error with status 409 had the type `internal-server-error` with the title "Conflict". The message stays withheld.
  - `addContentNegotiation()`: text, CSV and XML write an object without a prototype, as `Object.create(null)` makes it, like any other object. It was a 500, or JSON in place of CSV.
  - `bootstrap()` that fails ends the process on Node 24 and later too, where `process.exit()` can hang.
- Updated dependencies [e2bdcd1]
- Updated dependencies
  - @expressots/shared@5.0.1

## 5.0.0

### Major Changes

- 301d9ec: A class with a custom scope, as in `inScope("tenant")` or `@provideInScope(X, "tenant")`, is refused wherever it is bound (EXP4013): it would have one instance for all requests, while its name promises one for each tenant. Every container now refuses to give an instance of one, a child container and one of your own too. Once the application has started, `inScope()` with such a name throws at that line, on the application's container and on a child made from it. The check at the start still names every such class at once, and now also a service that extends a controller. A controller in a module with a scope is made for each request, as before.

  This also refuses a custom scope in a child container that is made anew for each request, although nothing is shared there. Use `inSingletonScope()` in that child container instead.

  `ScopeRegistry` and `globalScopeRegistry` are deprecated: the container no longer keeps an instance in them.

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

- 752cb89: A v4 application that asks for something it would not get is now told so at the start. A class with a custom scope refuses the start, or the load of a lazy module (EXP4013), as does a class that extends `GuardCache` and overrides a method (EXP4019). `SecurityContext`, `ISecurityContext`, `PermissionPreloaderMiddleware`, `defaultAuthorizationConfig` and the options `enableCaching`, `enablePreloading`, `scopeExtractors` and `defaultGuardPriority`, which had no effect, are removed. A subclass of `PermissionGuard` in the container asks the principal, as every other guard does.

  `ValidateDTO()` and a route validated by a class with rules refuse the start (EXP3002) when class-validator or class-transformer is not installed.

  In production an error answer carries the text of an error only when it is meant for the client: an `AppError`, or an error with `expose: true`. Any other error gets the general text, and the log has the whole error. This also holds for `details`, `errorCode`, `validationErrors` and for an error that a validator throws or that a `fileFilter` of `@FileUpload()` calls back with, and `showStackTrace` then shows the calls without the message. The 4xx status of such an error stays with `problemJson` and without an error handler; `setErrorHandler()` alone answers 500, as before. `setErrorHandler()` without `problemJson` now logs what it answers with a 5xx. With `problemJson`, the refusals of uploads, of formats and of `ValidateDTO()` no longer repeat the members of 4.x's own answer.

  A class whose constructor would get its arguments in the wrong places refuses the start (EXP1002): one with its own `@unmanaged()` before a parameter that the container fills, or with undecorated parameters below a base class that has `@unmanaged()`.

  The test helpers do what they are asked or say that they cannot. `cleanup()` and `close()` of `createTestApp()` run the providers' `shutdown()` and `serverShutdown()` by default (`shutdown: false` turns it off), and put back all of `process.env`. A mock without a value (EXP4015) and an SQL `UPDATE` in the test database (EXP4006) throw, an application without a container is refused with EXP1014, and a snapshot that does not exist fails when `CI` is set. Options without effect and `verifyAllMocks()` are deprecated.

- bab6f17: The framework's guards answer a caller that is not authenticated with 401, `WWW-Authenticate: Bearer` and `Cache-Control: no-store`, where 4.x answered 403: `@RequireRoles()` and `RoleGuard`, `RequirePermission()` and `PermissionGuard`, `RequireResourceOwner()` and `ResourceOwnerGuard`, `RequirePolicy()` and `AttributeBasedGuard`. A caller that is authenticated and refused gets 403, as before, and a caller that the guard allows still passes. No answer names the role or the permission; the log does. A client that signs in again on 401 now does so on these routes too.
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

- 65ac412: Views, sessions and static files of a v4 application do what their options say, and a setting that is missing is named at the start.

  **The view debugger (`/__views`)**

  - It is on when `NODE_ENV` is `development` by name, no longer when it is unset, `test` or any other name. `expressots dev` sets it. The one line that turns it on elsewhere: `await this.Middleware.render({ debug: true })`.
  - It answers requests made on the same machine to a local name, such as `http://localhost:3000/__views`. For any other request, also one that a page of another website makes, the routes do not exist.
  - Do not turn it on behind a proxy that others can reach: a request that a proxy on the same machine passes on can look like one made there.
  - It runs after the application's own middleware, so what that asks of a request holds here too. With `static({ spa: true })`, `/__views` is the debugger's while it is on.
  - It names views from their folder, as `render()` takes them, and shows of the configuration the engine and the folders.

  **`render()` of the render service**

  - The view is always a file inside `viewsDir`, for ejs, pug, Handlebars and React, also once symbolic links are followed. Another name is refused with an error that says so. The one line for views kept elsewhere is their folder in the list: `render({ viewsDir: ["views", "../shared"] })`.
  - pug, Handlebars and React look in every folder of that list. Only ejs did.
  - Partials, layouts and includes work as before. So do `res.render()` and `@Render`, which use the view lookup of Express.
  - The page of the React adapter writes the view name into its script as a JavaScript string, whatever characters it has.

  **`session()`**

  - The types `cookie` and `store` refuse the start with EXP4023 when the secret is missing or blank, alone, in a list or in `keys`. The message names the option and the fix.
  - The type `cookie` uses every secret of a list, in its order: the first signs, all are accepted. Only the first was used, so a new secret ended all sessions. Now `secret: [newSecret, oldSecret]` keeps them.

  **`static()`**

  - `headers` and `cacheControl` are sent. They had no effect; remove them if you do not want them.
  - A header that cannot be sent, such as one whose variable is not set, is named at the start with EXP4006.
  - An error in `options.setHeaders` is logged, and the application goes on. That file is not sent.
  - `directoryListing` is marked as deprecated: it never had an effect, and has none now.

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

- 752cb89: `attach()` of the test request builder throws (EXP4006) and says how to test an upload. It never sent the file.
- 035cb79: v5 is no longer called a preview.

  - **core, compat:** `FrameworkErrorCodeInfo` has no `preview` field any more, and no entry of `frameworkErrorCodes` carries it: every code is stable. Code that read `preview` can drop it.
  - **core:** `llms.txt` lists every error code a v5 project can meet, with what to do about it.
  - **cli:** `expressots check --help` says "v5 project". The v5 starter's `docs/agents.md` has the same list of codes, and the first command in its `AGENTS.md` also works in a project without the sample's `src/audit`.
  - **micro, adapter-express, studio-agent:** the README files and a type's comment name `@expressots/core`, not `@expressots/core/next`.

### Patch Changes

- 1efeb9b: The fix of `EXP1012` works with npm too. In a v4 project that has `@expressots/core` 5 installed, a plain `npm install` keeps it after `package.json` names `npm:@expressots/compat@^5.0.0`, because npm compares versions only. The error, the compiler's message, `expressots check` and `expressots upgrade` now give npm's command beside the line: `npm install @expressots/core@npm:@expressots/compat@5`. For pnpm, Yarn and Bun the line and an install are enough, as before. Where `package.json` and the installed core differ, `expressots upgrade` names core in the install command for the same reason.

  The CLI's README no longer promises that every registry token stays out of an image: keep the whole secret in a variable, and none in a comment.

- Release v5.0.0
- 5642973: When two dependencies of a class both fail asynchronously, the log has the second error too. The caller gets the first one, as before. This holds for the constructor, for properties, for `@multiInject()` and for `getAllAsync()`.
- 54844f5: The React adapter loads the file whose name the view has, whatever characters are in it: `#`, `?` and `%` are part of the name. On Windows it can now load views that are ES modules.
- ac5921f: The error of an async middleware is answered now inside `use()`, `when()`, `timeout()` and `MiddlewareProfiler.wrap()` too, and `parallel()` logs it. `when()` and `addConditional()` wait for a condition that returns a promise. A `setHeaders` of `static()` that returns a promise which rejects is logged, and closes that connection only.
- a87296b: `expressots upgrade` and `expressots check` say what is wrong in a project whose `@expressots/micro` is `npm:@expressots/compat@…`, as the CLI of 4.6 wrote it, and give the install command of the project's package manager: `npm install "@expressots/micro@^5.0.0"`. `check` answered `Class extends value undefined is not a constructor or null`; it is `EXP4022` now. The README of `@expressots/compat` names `@expressots/cli`, `@expressots/studio` and `@expressots/studio-agent` among the packages that go to `^5.0.0`.
- bd602ff: The answer to a request body that cannot be read (broken JSON, too large, an unknown charset or encoding) carries the headers of `helmet` and `cors`, as the application's other answers do. It had neither where the parsers come first: with every preset that has `security`, with `parse()` before `security()`, with `add(express.json())` before `add(helmet())`, and in `micro()`. A page on an allowed origin can now read the `400`, `413` or `415`, and `X-Powered-By` is gone from it where `helmet` removes it.

  This works with `helmet` 6 to 9. Nothing has to change in an application, and its middleware runs in the same order. In these cases `helmet` and `cors` still count only from where they stand, so register them before the parsers:

  - inside `addConditional()` or a middleware of your own;
  - when you call `helmet()` or `cors()` yourself and a bundler has put the package into your own file, or the package is found neither from the working directory nor from the script that was started.

  `helmet` 9 returns a function without a name. The view of the middleware pipeline and Studio now show it as `helmetMiddleware`, in the category `security`, as they show earlier versions. `getRecommendations()` no longer says that security headers are missing in production when you added `helmet()` yourself.

- Updated dependencies
- Updated dependencies [3e014b1]
- Updated dependencies [7bcb713]
  - @expressots/shared@5.0.0

## 5.0.0-rc.2

### Major Changes

- 301d9ec: A class with a custom scope, as in `inScope("tenant")` or `@provideInScope(X, "tenant")`, is refused wherever it is bound (EXP4013): it would have one instance for all requests, while its name promises one for each tenant. Every container now refuses to give an instance of one, a child container and one of your own too. Once the application has started, `inScope()` with such a name throws at that line, on the application's container and on a child made from it. The check at the start still names every such class at once, and now also a service that extends a controller. A controller in a module with a scope is made for each request, as before.

  This also refuses a custom scope in a child container that is made anew for each request, although nothing is shared there. Use `inSingletonScope()` in that child container instead.

  `ScopeRegistry` and `globalScopeRegistry` are deprecated: the container no longer keeps an instance in them.

- Release v5.0.0-rc.2

### Patch Changes

- ac5921f: The error of an async middleware is answered now inside `use()`, `when()`, `timeout()` and `MiddlewareProfiler.wrap()` too, and `parallel()` logs it. `when()` and `addConditional()` wait for a condition that returns a promise. A `setHeaders` of `static()` that returns a promise which rejects is logged, and closes that connection only.
- Updated dependencies
  - @expressots/shared@5.0.0-rc.2

## 5.0.0-rc.1

### Major Changes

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

- 752cb89: A v4 application that asks for something it would not get is now told so at the start. A class with a custom scope refuses the start, or the load of a lazy module (EXP4013), as does a class that extends `GuardCache` and overrides a method (EXP4019). `SecurityContext`, `ISecurityContext`, `PermissionPreloaderMiddleware`, `defaultAuthorizationConfig` and the options `enableCaching`, `enablePreloading`, `scopeExtractors` and `defaultGuardPriority`, which had no effect, are removed. A subclass of `PermissionGuard` in the container asks the principal, as every other guard does.

  `ValidateDTO()` and a route validated by a class with rules refuse the start (EXP3002) when class-validator or class-transformer is not installed.

  In production an error answer carries the text of an error only when it is meant for the client: an `AppError`, or an error with `expose: true`. Any other error gets the general text, and the log has the whole error. This also holds for `details`, `errorCode`, `validationErrors` and for an error that a validator throws or that a `fileFilter` of `@FileUpload()` calls back with, and `showStackTrace` then shows the calls without the message. The 4xx status of such an error stays with `problemJson` and without an error handler; `setErrorHandler()` alone answers 500, as before. `setErrorHandler()` without `problemJson` now logs what it answers with a 5xx. With `problemJson`, the refusals of uploads, of formats and of `ValidateDTO()` no longer repeat the members of 4.x's own answer.

  A class whose constructor would get its arguments in the wrong places refuses the start (EXP1002): one with its own `@unmanaged()` before a parameter that the container fills, or with undecorated parameters below a base class that has `@unmanaged()`.

  The test helpers do what they are asked or say that they cannot. `cleanup()` and `close()` of `createTestApp()` run the providers' `shutdown()` and `serverShutdown()` by default (`shutdown: false` turns it off), and put back all of `process.env`. A mock without a value (EXP4015) and an SQL `UPDATE` in the test database (EXP4006) throw, an application without a container is refused with EXP1014, and a snapshot that does not exist fails when `CI` is set. Options without effect and `verifyAllMocks()` are deprecated.

- bab6f17: The framework's guards answer a caller that is not authenticated with 401, `WWW-Authenticate: Bearer` and `Cache-Control: no-store`, where 4.x answered 403: `@RequireRoles()` and `RoleGuard`, `RequirePermission()` and `PermissionGuard`, `RequireResourceOwner()` and `ResourceOwnerGuard`, `RequirePolicy()` and `AttributeBasedGuard`. A caller that is authenticated and refused gets 403, as before, and a caller that the guard allows still passes. No answer names the role or the permission; the log does. A client that signs in again on 401 now does so on these routes too.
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

- 65ac412: Views, sessions and static files of a v4 application do what their options say, and a setting that is missing is named at the start.

  **The view debugger (`/__views`)**

  - It is on when `NODE_ENV` is `development` by name, no longer when it is unset, `test` or any other name. `expressots dev` sets it. The one line that turns it on elsewhere: `await this.Middleware.render({ debug: true })`.
  - It answers requests made on the same machine to a local name, such as `http://localhost:3000/__views`. For any other request, also one that a page of another website makes, the routes do not exist.
  - Do not turn it on behind a proxy that others can reach: a request that a proxy on the same machine passes on can look like one made there.
  - It runs after the application's own middleware, so what that asks of a request holds here too. With `static({ spa: true })`, `/__views` is the debugger's while it is on.
  - It names views from their folder, as `render()` takes them, and shows of the configuration the engine and the folders.

  **`render()` of the render service**

  - The view is always a file inside `viewsDir`, for ejs, pug, Handlebars and React, also once symbolic links are followed. Another name is refused with an error that says so. The one line for views kept elsewhere is their folder in the list: `render({ viewsDir: ["views", "../shared"] })`.
  - pug, Handlebars and React look in every folder of that list. Only ejs did.
  - Partials, layouts and includes work as before. So do `res.render()` and `@Render`, which use the view lookup of Express.
  - The page of the React adapter writes the view name into its script as a JavaScript string, whatever characters it has.

  **`session()`**

  - The types `cookie` and `store` refuse the start with EXP4023 when the secret is missing or blank, alone, in a list or in `keys`. The message names the option and the fix.
  - The type `cookie` uses every secret of a list, in its order: the first signs, all are accepted. Only the first was used, so a new secret ended all sessions. Now `secret: [newSecret, oldSecret]` keeps them.

  **`static()`**

  - `headers` and `cacheControl` are sent. They had no effect; remove them if you do not want them.
  - A header that cannot be sent, such as one whose variable is not set, is named at the start with EXP4006.
  - An error in `options.setHeaders` is logged, and the application goes on. That file is not sent.
  - `directoryListing` is marked as deprecated: it never had an effect, and has none now.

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

- 752cb89: `attach()` of the test request builder throws (EXP4006) and says how to test an upload. It never sent the file.
- Release v5.0.0-rc.1
- 035cb79: v5 is no longer called a preview.

  - **core, compat:** `FrameworkErrorCodeInfo` has no `preview` field any more, and no entry of `frameworkErrorCodes` carries it: every code is stable. Code that read `preview` can drop it.
  - **core:** `llms.txt` lists every error code a v5 project can meet, with what to do about it.
  - **cli:** `expressots check --help` says "v5 project". The v5 starter's `docs/agents.md` has the same list of codes, and the first command in its `AGENTS.md` also works in a project without the sample's `src/audit`.
  - **micro, adapter-express, studio-agent:** the README files and a type's comment name `@expressots/core`, not `@expressots/core/next`.

### Patch Changes

- 5642973: When two dependencies of a class both fail asynchronously, the log has the second error too. The caller gets the first one, as before. This holds for the constructor, for properties, for `@multiInject()` and for `getAllAsync()`.
- 54844f5: The React adapter loads the file whose name the view has, whatever characters are in it: `#`, `?` and `%` are part of the name. On Windows it can now load views that are ES modules.
- a87296b: `expressots upgrade` and `expressots check` say what is wrong in a project whose `@expressots/micro` is `npm:@expressots/compat@…`, as the CLI of 4.6 wrote it, and give the install command of the project's package manager: `npm install "@expressots/micro@^5.0.0"`. `check` answered `Class extends value undefined is not a constructor or null`; it is `EXP4022` now. The README of `@expressots/compat` names `@expressots/cli`, `@expressots/studio` and `@expressots/studio-agent` among the packages that go to `^5.0.0`.
- bd602ff: The answer to a request body that cannot be read (broken JSON, too large, an unknown charset or encoding) carries the headers of `helmet` and `cors`, as the application's other answers do. It had neither where the parsers come first: with every preset that has `security`, with `parse()` before `security()`, with `add(express.json())` before `add(helmet())`, and in `micro()`. A page on an allowed origin can now read the `400`, `413` or `415`, and `X-Powered-By` is gone from it where `helmet` removes it.

  This works with `helmet` 6 to 9. Nothing has to change in an application, and its middleware runs in the same order. In these cases `helmet` and `cors` still count only from where they stand, so register them before the parsers:

  - inside `addConditional()` or a middleware of your own;
  - when you call `helmet()` or `cors()` yourself and a bundler has put the package into your own file, or the package is found neither from the working directory nor from the script that was started.

  `helmet` 9 returns a function without a name. The view of the middleware pipeline and Studio now show it as `helmetMiddleware`, in the category `security`, as they show earlier versions. `getRecommendations()` no longer says that security headers are missing in production when you added `helmet()` yourself.

- Updated dependencies [3e014b1]
- Updated dependencies
- Updated dependencies [7bcb713]
  - @expressots/shared@5.0.0-rc.1
