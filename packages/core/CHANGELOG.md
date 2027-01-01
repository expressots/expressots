# @expressots/core

## 5.1.0

### Minor Changes

- Release v5.1.0

### Patch Changes

- c4f350d: `llms.txt`, the README and the comment on `cookie()` name `@expressots/auth` for a session, and `llms.txt` explains its codes again: EXP1011, EXP2007 and EXP2008.
- Updated dependencies
  - @expressots/micro@5.1.0

## 5.0.1

### Patch Changes

- 7909ff3: A middleware and an interceptor can set a header on every answer. What `next()` gives them now has headers that can be changed, also when the handler returned `Response.redirect()`, `Response.error()` or an answer of `fetch()`: those became a 500 (`TypeError: immutable`). Status, body, `location` and every `set-cookie` stay, and a body is not read. Only an answer whose headers cannot be changed is copied, and only where a middleware or an interceptor gets it.
- aad4e6a: Mistakes that ended in an error without a fix now name one:

  - A function in `guards` or `interceptors`, and a `useClass` that is no class, stop the start with EXP4006. A provider that something needs and that has no `useClass`, `useValue` or `useFactory` stops it with EXP1016. Both were a `TypeError` without a code.
  - EXP1003 names `createApp()` where a guard, an interceptor or the authenticator itself is made per request. The name was empty.
  - The fixes of EXP1003 and EXP1008 also work for a class listed with `useClass`: list it with `scope: "application"`.
  - A handler that reads the request's body again, as with `request.formData()`, gets an error that points to the handler's `body`.

- ce90dd4: `llms.txt` says that a multipart field is a string if the caller sent text, and that `z.file()` checks it.
- Release v5.0.1
- a6836b9: `rateLimit()` counts from zero for each `createTestApp()`, so a test no longer gets a 429 for the requests of an earlier one in its file. It takes both packages in this version.
- Updated dependencies [7909ff3]
- Updated dependencies [aad4e6a]
- Updated dependencies [a6836b9]
- Updated dependencies [ce90dd4]
- Updated dependencies
- Updated dependencies [7909ff3]
- Updated dependencies [a6836b9]
  - @expressots/micro@5.0.1

## 5.0.0

### Major Changes

- 87e8894: For those who used the v5 preview of 4.6: a route with a body schema now answers 400 to a body of an unknown type.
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

- 9e49132: For those who used the v5 preview of 4.6: tests that forgot `.execute()` after an expectation now fail. `cleanup()` of `createTestApp()` from `@expressots/core/testing` throws EXP1015 when a request has expectations and was never sent, because `.execute()` is missing. It names each request with its method, path and line, after it has cleaned up everything.

  `cleanup()` puts back `NODE_ENV` and the variables of `env` in whatever order test applications close. Closing the first one first left the test's values in `process.env`.

- e498faa: For those who used the v5 preview of 4.6: read `error.cause.code` where you read `error.code` of a provider's failed `bootstrap()` from `serve()`. Returning an error from a handler no longer compiles: throw it.

  - `serve()` rejects with EXP4003 when a provider's `bootstrap()` fails: `Db.bootstrap() failed: …`, with a fix. The error that `bootstrap()` threw is its `cause`.
  - A `bootstrap()` that waits for something nothing can settle no longer ends the process with 0 and no word: `serve()` names it and the process ends with 1.
  - `header()`, `body()` and `withBody()` on a test request say which name to use: `set(name, value)` or `send(value)`.

- f76c926: For those who used the v5 preview of 4.6: `authenticate` takes a class again, and no plain function, which releases 4.6.1 to 4.6.4 took. A function stops the start with `EXP1007`, whether a route has guards or not, and is never called. So does a class with no `authenticate()` method.

  Move the function's body into a class. It can now `inject()` what it needs:

  ```ts
  // before
  createApp([UserModule], {
    authenticate: (request) => {
      const user = USERS.get(request.headers.get("x-api-key") ?? "");
      return user && { details: user, roles: user.roles };
    },
  });

  // after
  @provideSingleton()
  class KeyAuth implements Authenticator {
    authenticate(request: Request) {
      const user = USERS.get(request.headers.get("x-api-key") ?? "");
      return user && { details: user, roles: user.roles };
    }
  }
  createApp([UserModule], { authenticate: KeyAuth });
  ```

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

- 035cb79: v5 is no longer called a preview.

  - **core, compat:** `FrameworkErrorCodeInfo` has no `preview` field any more, and no entry of `frameworkErrorCodes` carries it: every code is stable. Code that read `preview` can drop it.
  - **core:** `llms.txt` lists every error code a v5 project can meet, with what to do about it.
  - **cli:** `expressots check --help` says "v5 project". The v5 starter's `docs/agents.md` has the same list of codes, and the first command in its `AGENTS.md` also works in a project without the sample's `src/audit`.
  - **micro, adapter-express, studio-agent:** the README files and a type's comment name `@expressots/core`, not `@expressots/core/next`.

- 94d77f0: For those who used the v5 preview of 4.6: `public` counts only when it is exactly `true`; any other value leaves the route guarded.

  More about guards and callers in v5:

  - `authenticate` that gives a promise as `details` is refused with `EXP4016`, as a returned error is: await what goes into `details`.
  - A 401 that is thrown, as `new AppError("Expired", 401)` from `authenticate`, has `WWW-Authenticate` and `Cache-Control: no-store`, as every other 401 of an application that authenticates.
  - `EXP1009` finds two routes whose paths differ only in letter case: the router answers both with the first.
  - `combineGuards()` without guards refuses, as `anyGuards()` does.

- 7d63793: **A v5 application whose `NODE_ENV` is not set now runs as production**, on Node, Bun and Deno too, as it already did on Cloudflare Workers and AWS Lambda. If you run v5 without `NODE_ENV`, you see general error texts, JSON log lines and no development warnings, and Studio does not start by itself. To get the details back while you develop, set `NODE_ENV=development`, for example in `.env`.

  - Only a written `development` or `test`, in `NODE_ENV` or in the `environment` option, shows details. An empty `NODE_ENV` counts as not set.
  - Test runners that do not set `NODE_ENV`, such as `node --test` and `deno test`, see production's texts too, unless the test uses `createTestApp()`.
  - `expressots dev` sets `development` for a v5 project when `NODE_ENV` is not set, and `expressots check` goes on naming unguarded routes.
  - v4 applications (`@expressots/compat`, `@expressots/adapter-express`) keep their rule: not set is development.

### Patch Changes

- 1efeb9b: The fix of `EXP1012` works with npm too. In a v4 project that has `@expressots/core` 5 installed, a plain `npm install` keeps it after `package.json` names `npm:@expressots/compat@^5.0.0`, because npm compares versions only. The error, the compiler's message, `expressots check` and `expressots upgrade` now give npm's command beside the line: `npm install @expressots/core@npm:@expressots/compat@5`. For pnpm, Yarn and Bun the line and an install are enough, as before. Where `package.json` and the installed core differ, `expressots upgrade` names core in the install command for the same reason.

  The CLI's README no longer promises that every registry token stays out of an image: keep the whole secret in a variable, and none in a comment.

- Release v5.0.0
- 98cbd6a: Five texts of `expressots upgrade` now work when they are followed as printed. What `--write` writes is the same.

  - **`@FileUpload()`:** the printed upload handler refuses what is not one file with 400, before it looks at the size. The text also says that v4 refuses files in other fields and v5 does not. A `@request()` beside `@FileUpload()` no longer gets a fix of its own.
  - **`req.session`:** v5 has no session of its own, and the fix says so: keep the controller on v4, or keep the state in a service, by the caller's id.
  - **An interceptor that reads the context:** the fix gives the order that works. Take that out, run `upgrade --write`, then put it back in v5's form.
  - **A test of both halves:** the text says that the last run blocks until `fallback` and v4's class are out of the test.

  The upload example in the README of `@expressots/core` has the same check.

- 636eaf3: `expressots check` names the wiring mistakes of a v5 project that the start lets pass, each with its class or token, the file, why, and the fix as code.

  - It fails for a class with routes and no `@controller()`, a provider without `useClass`, `useValue` or `useFactory` or with one misspelt (`EXP1016`, new), a constructor with a required parameter (`EXP1002`) and a `status` no response can have (`EXP4006`).
  - It warns of a controller without a route, a factory that gives a promise and a provider's unknown key (`EXP1016`).
  - An error thrown in a constructor or a factory names the class or the token.
  - `@expressots/compat` left in the place of `@expressots/core` after an upgrade is `EXP4022` (new), with the command that corrects it.

  `createModule([UserController], [UserService])` is answered with the one list to write, no longer with `has no option "0"`.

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

- 52e44b1: **`llms.txt` shows the handler's type taken from the route's options** with `Input<typeof X>`, in place of a second copy of it.
- 752cb89: `attach()` of the test request builder throws (EXP4006) and says how to test an upload. It never sent the file.
- d340d5a: Documentation only. `emit(event, { defer: true })` starts the listeners at once, so what they do before their first real wait delays the response. `status` in `describe()` is what the route names, else 200, also where it answers 204 because its handler returns nothing. micro's README says which wrong `Content-Length` is a 500 and which one closes the connection.
- 26dac32: v5: the fix of `EXP4008` says who reads `.env`: `expressots dev` and Bun do, and Node needs `--env-file-if-exists=.env`. It named only the last.
- 29c6a7d: Two errors name the fix that works. EXP1001, for an abstract class that nothing provides, said to mark it with `@provide()` or `@provideSingleton()`: the application then started, and its routes answered 500. It now says to mark a class that is not abstract, or to list `{ provide, useClass or useValue }` in a module. EXP4006, for a module inside `createModule([...])`, now says that modules go in `createApp([...])`.
- 70eeff6: EXP1003 names a fix that also works for a token. For `{ provide: NAME, useFactory }`, injected by a class made once, it said to mark the token with `@provideSingleton()`, which only a class can take. It now says: mark its class with `@provideSingleton()`, or list it with `scope: "application"`, or pass it as an argument.
- 0569e44: - A path written in plain letters, such as `/café`, `/a b` or `/menü/:id`, matches what a browser sends for it: in routes, `app.use(path)`, `globalPrefix`, and v5's controllers and `prefix`. The encoded form, `/caf%C3%A9`, works as before. `routes()`, `describe()`, `expressots inspect` and the OpenAPI document show the path as you wrote it.
  - v5 stops at start (EXP1009) when two routes differ only in how a letter is written, `/café` and `/caf%C3%A9`. Two that differ in the case of a letter outside A to Z are two paths.
  - A body over `maxBodySize` is answered with 413 also when a middleware holds an unread `request.clone()`.
- 709f6dd: - `micro().use(path, …)` refuses a path with a pattern, such as `"/admin/*"`, `"*"` or `"/api/:id"`, with `EXP4006`. The path is a plain prefix that covers itself and everything below it, and the error names the line to write: `use("/admin", …)`, or `use(…)` without a path for every request.
  - `serve()` and `toNodeHandler()` answer TRACE with 400 before the application sees it, with the light request too, as with `lightweight: false`.
- 9bbc9ae: `expressots openapi` and the texts about `rateLimit()` say more exactly what they do:

  - In a v5 project `openapi` also stops when a route's path holds a secret from the environment, and the message shows the variable's name in its place. It knows more names: salts, seeds, signing names, `AUTH`, `BEARER` and names like `STRIPE_SK`. The README lists them.
  - `openapi` stops with the reason and the fix when `expressots.config.ts` does not load. It took such a project for v4 and installed Studio.
  - The README says that the document shows guards only, and that `x-guarded` does not say what a guard decides.
  - The warning of `rateLimit()`, the README and `llms.txt` say what to do where no client address is known: on Bun and Deno start the application with `serve()`, on Workers use the platform's own rate limiting.

- be8def2: **No cache keeps a 401 or 403 that the application's code throws.** A thrown 403, such as `new AppError("Not yours", 403)` after an ownership check in a service, is now answered with `Cache-Control: no-store`, as a guard's own refusal is. So is a thrown 401 where there is no `authenticate` to name a scheme, and the `HttpError` of an application made with `micro()`. A `Response` of your own keeps the headers you gave it, and no other status changes.
- a87296b: `expressots upgrade` and `expressots check` say what is wrong in a project whose `@expressots/micro` is `npm:@expressots/compat@…`, as the CLI of 4.6 wrote it, and give the install command of the project's package manager: `npm install "@expressots/micro@^5.0.0"`. `check` answered `Class extends value undefined is not a constructor or null`; it is `EXP4022` now. The README of `@expressots/compat` names `@expressots/cli`, `@expressots/studio` and `@expressots/studio-agent` among the packages that go to `^5.0.0`.
- 42073cb: The links to the docs lead to the pages of ExpressoTS 5: `/docs/framework/…`, and `/docs/prologue/migrate-to-v5`, which `expressots upgrade` prints. The old addresses redirect.

  - **cli:** `expressots new` writes the folder `templates/starter`, which was `templates/v5-preview`. A project from `npx degit expressots/templates/v5-preview` needs the new name; a released CLI takes the templates of its own version and works as before. The starter's `docs/agents.md` says which bodies a schema checks, and how a route takes raw bytes.
  - **core:** `llms.txt` says the same.

- b26f4e4: The texts that a developer or a coding agent works from say what the code does.

  - **core:** `llms.txt` says that `serve()` opens no port and rejects with EXP4003 when a provider's `bootstrap()` fails, and that only an exported handler answers 503. It has better fixes for EXP1003, EXP2005 and EXP3003, and no longer lists the codes of `@expressots/auth`, which is not on npm.
  - **cli:** a new project's `docs/agents.md` says the same, and explains events, middleware, values from a factory and `anyGuards()`. Its README says that you list an `@onEvent` handler in a module yourself. The help of `generate --priority` says what it orders: an event handler, or a v4 interceptor; lower runs first.

- Updated dependencies
- Updated dependencies [7a0bd5e]
- Updated dependencies [d340d5a]
- Updated dependencies [e498faa]
- Updated dependencies [13f48d9]
- Updated dependencies [a4bb7f5]
- Updated dependencies [0569e44]
- Updated dependencies [94d77f0]
- Updated dependencies [9e383c7]
- Updated dependencies [709f6dd]
- Updated dependencies [54844f5]
- Updated dependencies [4048177]
- Updated dependencies [64f5cb2]
- Updated dependencies [9bbc9ae]
- Updated dependencies [82c6505]
- Updated dependencies [be8def2]
- Updated dependencies [340b14e]
- Updated dependencies [035cb79]
- Updated dependencies [7d63793]
  - @expressots/micro@5.0.0

## 5.0.0-rc.2

### Major Changes

- Release v5.0.0-rc.2

### Patch Changes

- Updated dependencies [a4bb7f5]
- Updated dependencies [64f5cb2]
- Updated dependencies
  - @expressots/micro@5.0.0-rc.2

## 5.0.0-rc.1

### Major Changes

- 87e8894: For those who used the v5 preview of 4.6: a route with a body schema now answers 400 to a body of an unknown type.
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

- 9e49132: For those who used the v5 preview of 4.6: tests that forgot `.execute()` after an expectation now fail. `cleanup()` of `createTestApp()` from `@expressots/core/testing` throws EXP1015 when a request has expectations and was never sent, because `.execute()` is missing. It names each request with its method, path and line, after it has cleaned up everything.

  `cleanup()` puts back `NODE_ENV` and the variables of `env` in whatever order test applications close. Closing the first one first left the test's values in `process.env`.

- e498faa: For those who used the v5 preview of 4.6: read `error.cause.code` where you read `error.code` of a provider's failed `bootstrap()` from `serve()`. Returning an error from a handler no longer compiles: throw it.

  - `serve()` rejects with EXP4003 when a provider's `bootstrap()` fails: `Db.bootstrap() failed: …`, with a fix. The error that `bootstrap()` threw is its `cause`.
  - A `bootstrap()` that waits for something nothing can settle no longer ends the process with 0 and no word: `serve()` names it and the process ends with 1.
  - `header()`, `body()` and `withBody()` on a test request say which name to use: `set(name, value)` or `send(value)`.

- Release v5.0.0-rc.1
- f76c926: For those who used the v5 preview of 4.6: `authenticate` takes a class again, and no plain function, which releases 4.6.1 to 4.6.4 took. A function stops the start with `EXP1007`, whether a route has guards or not, and is never called. So does a class with no `authenticate()` method.

  Move the function's body into a class. It can now `inject()` what it needs:

  ```ts
  // before
  createApp([UserModule], {
    authenticate: (request) => {
      const user = USERS.get(request.headers.get("x-api-key") ?? "");
      return user && { details: user, roles: user.roles };
    },
  });

  // after
  @provideSingleton()
  class KeyAuth implements Authenticator {
    authenticate(request: Request) {
      const user = USERS.get(request.headers.get("x-api-key") ?? "");
      return user && { details: user, roles: user.roles };
    }
  }
  createApp([UserModule], { authenticate: KeyAuth });
  ```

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

- 035cb79: v5 is no longer called a preview.

  - **core, compat:** `FrameworkErrorCodeInfo` has no `preview` field any more, and no entry of `frameworkErrorCodes` carries it: every code is stable. Code that read `preview` can drop it.
  - **core:** `llms.txt` lists every error code a v5 project can meet, with what to do about it.
  - **cli:** `expressots check --help` says "v5 project". The v5 starter's `docs/agents.md` has the same list of codes, and the first command in its `AGENTS.md` also works in a project without the sample's `src/audit`.
  - **micro, adapter-express, studio-agent:** the README files and a type's comment name `@expressots/core`, not `@expressots/core/next`.

- 94d77f0: For those who used the v5 preview of 4.6: `public` counts only when it is exactly `true`; any other value leaves the route guarded.

  More about guards and callers in v5:

  - `authenticate` that gives a promise as `details` is refused with `EXP4016`, as a returned error is: await what goes into `details`.
  - A 401 that is thrown, as `new AppError("Expired", 401)` from `authenticate`, has `WWW-Authenticate` and `Cache-Control: no-store`, as every other 401 of an application that authenticates.
  - `EXP1009` finds two routes whose paths differ only in letter case: the router answers both with the first.
  - `combineGuards()` without guards refuses, as `anyGuards()` does.

- 7d63793: **A v5 application whose `NODE_ENV` is not set now runs as production**, on Node, Bun and Deno too, as it already did on Cloudflare Workers and AWS Lambda. If you run v5 without `NODE_ENV`, you see general error texts, JSON log lines and no development warnings, and Studio does not start by itself. To get the details back while you develop, set `NODE_ENV=development`, for example in `.env`.

  - Only a written `development` or `test`, in `NODE_ENV` or in the `environment` option, shows details. An empty `NODE_ENV` counts as not set.
  - Test runners that do not set `NODE_ENV`, such as `node --test` and `deno test`, see production's texts too, unless the test uses `createTestApp()`.
  - `expressots dev` sets `development` for a v5 project when `NODE_ENV` is not set, and `expressots check` goes on naming unguarded routes.
  - v4 applications (`@expressots/compat`, `@expressots/adapter-express`) keep their rule: not set is development.

### Patch Changes

- 636eaf3: `expressots check` names the wiring mistakes of a v5 project that the start lets pass, each with its class or token, the file, why, and the fix as code.

  - It fails for a class with routes and no `@controller()`, a provider without `useClass`, `useValue` or `useFactory` or with one misspelt (`EXP1016`, new), a constructor with a required parameter (`EXP1002`) and a `status` no response can have (`EXP4006`).
  - It warns of a controller without a route, a factory that gives a promise and a provider's unknown key (`EXP1016`).
  - An error thrown in a constructor or a factory names the class or the token.
  - `@expressots/compat` left in the place of `@expressots/core` after an upgrade is `EXP4022` (new), with the command that corrects it.

  `createModule([UserController], [UserService])` is answered with the one list to write, no longer with `has no option "0"`.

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

- 52e44b1: **`llms.txt` shows the handler's type taken from the route's options** with `Input<typeof X>`, in place of a second copy of it.
- 752cb89: `attach()` of the test request builder throws (EXP4006) and says how to test an upload. It never sent the file.
- d340d5a: Documentation only. `emit(event, { defer: true })` starts the listeners at once, so what they do before their first real wait delays the response. `status` in `describe()` is what the route names, else 200, also where it answers 204 because its handler returns nothing. micro's README says which wrong `Content-Length` is a 500 and which one closes the connection.
- 26dac32: v5: the fix of `EXP4008` says who reads `.env`: `expressots dev` and Bun do, and Node needs `--env-file-if-exists=.env`. It named only the last.
- 29c6a7d: Two errors name the fix that works. EXP1001, for an abstract class that nothing provides, said to mark it with `@provide()` or `@provideSingleton()`: the application then started, and its routes answered 500. It now says to mark a class that is not abstract, or to list `{ provide, useClass or useValue }` in a module. EXP4006, for a module inside `createModule([...])`, now says that modules go in `createApp([...])`.
- 70eeff6: EXP1003 names a fix that also works for a token. For `{ provide: NAME, useFactory }`, injected by a class made once, it said to mark the token with `@provideSingleton()`, which only a class can take. It now says: mark its class with `@provideSingleton()`, or list it with `scope: "application"`, or pass it as an argument.
- 0569e44: - A path written in plain letters, such as `/café`, `/a b` or `/menü/:id`, matches what a browser sends for it: in routes, `app.use(path)`, `globalPrefix`, and v5's controllers and `prefix`. The encoded form, `/caf%C3%A9`, works as before. `routes()`, `describe()`, `expressots inspect` and the OpenAPI document show the path as you wrote it.
  - v5 stops at start (EXP1009) when two routes differ only in how a letter is written, `/café` and `/caf%C3%A9`. Two that differ in the case of a letter outside A to Z are two paths.
  - A body over `maxBodySize` is answered with 413 also when a middleware holds an unread `request.clone()`.
- 709f6dd: - `micro().use(path, …)` refuses a path with a pattern, such as `"/admin/*"`, `"*"` or `"/api/:id"`, with `EXP4006`. The path is a plain prefix that covers itself and everything below it, and the error names the line to write: `use("/admin", …)`, or `use(…)` without a path for every request.
  - `serve()` and `toNodeHandler()` answer TRACE with 400 before the application sees it, with the light request too, as with `lightweight: false`.
- 9bbc9ae: `expressots openapi` and the texts about `rateLimit()` say more exactly what they do:

  - In a v5 project `openapi` also stops when a route's path holds a secret from the environment, and the message shows the variable's name in its place. It knows more names: salts, seeds, signing names, `AUTH`, `BEARER` and names like `STRIPE_SK`. The README lists them.
  - `openapi` stops with the reason and the fix when `expressots.config.ts` does not load. It took such a project for v4 and installed Studio.
  - The README says that the document shows guards only, and that `x-guarded` does not say what a guard decides.
  - The warning of `rateLimit()`, the README and `llms.txt` say what to do where no client address is known: on Bun and Deno start the application with `serve()`, on Workers use the platform's own rate limiting.

- be8def2: **No cache keeps a 401 or 403 that the application's code throws.** A thrown 403, such as `new AppError("Not yours", 403)` after an ownership check in a service, is now answered with `Cache-Control: no-store`, as a guard's own refusal is. So is a thrown 401 where there is no `authenticate` to name a scheme, and the `HttpError` of an application made with `micro()`. A `Response` of your own keeps the headers you gave it, and no other status changes.
- a87296b: `expressots upgrade` and `expressots check` say what is wrong in a project whose `@expressots/micro` is `npm:@expressots/compat@…`, as the CLI of 4.6 wrote it, and give the install command of the project's package manager: `npm install "@expressots/micro@^5.0.0"`. `check` answered `Class extends value undefined is not a constructor or null`; it is `EXP4022` now. The README of `@expressots/compat` names `@expressots/cli`, `@expressots/studio` and `@expressots/studio-agent` among the packages that go to `^5.0.0`.
- 42073cb: The links to the docs lead to the pages of ExpressoTS 5: `/docs/framework/…`, and `/docs/prologue/migrate-to-v5`, which `expressots upgrade` prints. The old addresses redirect.

  - **cli:** `expressots new` writes the folder `templates/starter`, which was `templates/v5-preview`. A project from `npx degit expressots/templates/v5-preview` needs the new name; a released CLI takes the templates of its own version and works as before. The starter's `docs/agents.md` says which bodies a schema checks, and how a route takes raw bytes.
  - **core:** `llms.txt` says the same.

- b26f4e4: The texts that a developer or a coding agent works from say what the code does.

  - **core:** `llms.txt` says that `serve()` opens no port and rejects with EXP4003 when a provider's `bootstrap()` fails, and that only an exported handler answers 503. It has better fixes for EXP1003, EXP2005 and EXP3003, and no longer lists the codes of `@expressots/auth`, which is not on npm.
  - **cli:** a new project's `docs/agents.md` says the same, and explains events, middleware, values from a factory and `anyGuards()`. Its README says that you list an `@onEvent` handler in a module yourself. The help of `generate --priority` says what it orders: an event handler, or a v4 interceptor; lower runs first.

- Updated dependencies [7a0bd5e]
- Updated dependencies [d340d5a]
- Updated dependencies [e498faa]
- Updated dependencies [13f48d9]
- Updated dependencies [0569e44]
- Updated dependencies [94d77f0]
- Updated dependencies [9e383c7]
- Updated dependencies [709f6dd]
- Updated dependencies [54844f5]
- Updated dependencies [4048177]
- Updated dependencies [9bbc9ae]
- Updated dependencies
- Updated dependencies [82c6505]
- Updated dependencies [be8def2]
- Updated dependencies [340b14e]
- Updated dependencies [035cb79]
- Updated dependencies [7d63793]
  - @expressots/micro@5.0.0-rc.1

## 4.6.4

### Patch Changes

- 6fea6de: Every middleware given to `this.Middleware.add()` runs, in the order it was added: two functions of one name, two instances of one `ExpressoMiddleware` class, and two entries for one path. Until now the second was skipped with a warning, so look for `already exists. Skipping...` in the log of your start: what it names runs from now on. The second is `name (2)` in the pipeline, in Studio and for `remove()`. The very same function or instance, added again for the same path or again without one, runs once, with a warning; the other middleware of its entry run. A second `parse()`, `security()`, `compress()`, `session()`, `logger()` or `static()` still adds nothing, and the warning now says that its options have no effect and how to set them. To replace the first, it names the entry as the pipeline lists it, such as `jsonParser (2)` beside a parser of your own.

  Upload handlers of multer are the exception, for the body of a request is read once. A second one without a path, or for the same path, is skipped with a warning, as before. Two of which one is for a path both stay, as do two for different paths and two in one entry. When both are for the same requests the first reads the uploads, and a warning names the path and the fix: one handler, or a path for each.

- Release v4.6.4
- 6fea6de: An answer as XML has valid names: the root's, the items', the attributes' and those of an object's keys. Each character that an XML name cannot have becomes `_`, and a name that begins with a digit, `-` or `.` gets `_` in front: `unit price` is `<unit_price>`, `2nd` is `<_2nd>`. A name that is valid stays as it is, letters outside ASCII included.
- Updated dependencies
  - @expressots/shared@4.6.4
  - @expressots/micro@4.6.4

## 4.6.3

### Patch Changes

- 0daa456: v4: when a dependency fails at once while another one, made asynchronously, is still being made, the caller gets the first error as before. If the other one fails too, its error is now logged once, and the application goes on. This also holds for the bindings of a `@multiInject()`. When both fail asynchronously, only the first error is reported, as before.

  Also logged once: the later failure of a dependency that `get()` found to be asynchronous, and of the deactivations of `unbind()`, `unbindAsync()`, `unbindAll()` and `unbindAllAsync()`.

- Release v4.6.3
- 9b953ba: - `@expressots/micro`: on Node, `ctx.body()`, `request.text()` and `request.body` reject when the client closed the connection before the body was read, so that the code after them runs, and a body that comes in small pieces is kept without the runtime's buffers.
  - `@expressots/core`, v5 preview: in the answer to a failed validation, an error's `field` is cut to 200 characters and its `message` to 500.
- d9a6ccf: v4: when a validator throws an error with a `code`, as those of system calls and of many libraries have, the 400 says "Validation failed unexpectedly" in production, and the error is logged. The text of an `AppError`, and of an error without a `code`, is sent as before. Development shows every text it showed before.

  Check after the update: an error class of your own that has a `code` no longer sends its text in production when a validator throws it. Throw an `AppError` to send it.

- Updated dependencies
- Updated dependencies [9b953ba]
  - @expressots/shared@4.6.3
  - @expressots/micro@4.6.3

## 4.6.2

### Patch Changes

- cfc279c: The README, `llms.txt` and the doc comments of `createTestApp()` show a v4 test with `shutdown: true`, so a pool or a timer that a provider opened does not keep Jest open after the tests.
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

- 090b7b8: v5 (`@expressots/core/next`) and micro: where a promise with its own `then` is taken, a rejection of the promise itself that its `then` does not hand on is no longer left unhandled.
- 8e9abd6: v5 (`@expressots/core/next`): a promise with its own `then` is awaited everywhere an application may return one: from `authenticate`, a guard, `combineGuards()`, `anyGuards()`, an async schema and an interceptor, as from a handler. What counts is what its `then` gives. And a `headers` schema that gives `null` or `undefined` now decides what the handler and the interceptors get, as with any other value.
- Release v4.6.2
- c32d45c: The v5 core (`@expressots/core/next`) does the same with less code: the start fills one container instead of listing the providers twice, and repeated code is written once. With everything else in this release, the Worker of the bundle gate goes from 16.90 to 16.89 KiB gzip, and from 12.90 to 12.95 KiB when minified first.
- 8ad617e: The requests to a v4 application of `createTestApp()` come from one client address, so a rate limit in a test counts them together on every machine.

  `localhost` is `::1` and `127.0.0.1`, and Node chooses for each connection: on a busy machine a test could get 200, 200, 200 in place of 200, 200, 429. Every request to `baseUrl` now has the address of the first one, in `req.ip` and `req.socket.remoteAddress`, whichever client sends it, a WebSocket too. The base URL, `req.hostname` and the `Host` header stay `localhost`. A request whose URL names `127.0.0.1` or `[::1]` keeps that address.

- 0b8f9e9: A v4 start that fails early no longer ends without a word. When a field initializer, the constructor or `globalConfiguration()` of the application threw, and the caller of `bootstrap()` caught the rejection and ended the process, it ended with status 1 and no output at all, not even what the caller printed: output is held back during a start, so that the banner comes first, and a start that failed that early never let it go. `bootstrap()` now prints what was held back, in order, and then the error, whatever the caller does with it. The console works normally again afterwards, also for an application that catches the error and goes on.

  The same holds without `bootstrap()`, for `new App()` with `listen()` or `getRequestListener()`, and when the application itself calls `process.exit()` during its start: what was held back is printed at the latest when the process ends. A callback given to `process.stdout.write()` or `process.stderr.write()` is now called during a start too.

  A start that works prints the same as before.

- 8f25dc5: `PerformanceInterceptor` records in the application's own `PerformanceInterceptorService`, also when that is bound after `setupInterceptorsForExpress()`: with `bind()` or `rebind()`, up to the first request that runs the interceptor. The metrics of the new service stayed empty after `rebind()`, and `bind()` made it ambiguous (EXP1013). A subclass of `PerformanceInterceptor` that the setup creates keeps the service it was created with, as before.

  The warning EXP4017 about interceptors no longer comes after a start that failed or was stopped. A process that ends because nothing is left to do, while `postServerInitialization()` still waits, now gives it before it ends.

  When `listen()` cannot open its port, for example because another process took it a moment before, the start now ends there: `postServerInitialization()` and the providers' `bootstrap()` no longer run, no banner is printed and no signal handlers are added. `listen()` rejects as before.

- 2352c8f: v5's `cookies` reads each cookie's name exactly as the browser sent it. Only the `;` and the spaces after it separate two cookies, as RFC 6265 writes them; any other space is part of the name.
- b2a06e1: Five corrections in the v5 preview (`@expressots/core/next`) and in `@expressots/micro`. The first two can change what your application answers:

  - **In production, only a message meant for the client is sent.** That is the message of an `HttpError`, an `AppError`, or an error with a status and `expose: true`, as `http-errors` sets it. Another error with a 4xx `status` or `statusCode`, such as one from an HTTP client, keeps its status, but its message, `details`, `errorCode` and `validationErrors` are no longer sent. It is now logged, as a 500 is. To send a message, throw an `HttpError` or an `AppError`.
  - **Every guard a route lists runs.** Only the same object or the same class, listed again, runs once. `describe()` lists them all. `requireAuth()` always gives the same guard, so repeating it still runs it once. An equal `requireRoles("admin")` on the application and on a route now runs twice.
  - **Several parameters in one path segment** are matched faster. What each parameter gets is the same as before.
  - **A deferred listener is handed to `waitUntil` with its own request**, and no longer again with every request after it. Listeners deferred by a handler that then throws, or by another deferred listener, are waited for too, and `app.stop()` waits for one deferred outside a request before it calls `shutdown()`. `EventEmitter.pending` is now a `Map`.
  - **A validation answer lists at most 100 errors**, for all parts of the request together. With more, `detail` says "More than 100 validation errors".

- 062509a: Something in v5's `createApp([...])` that is no module, such as a controller or a provider, stops the start with `EXP4006`, which names it and its fix: list it in a `createModule([...])`. It was a `TypeError` without a code. `describe()` names the module that a list makes `createApp`, not `combineModules(UserModule, ...)`.
- Updated dependencies [392c524]
- Updated dependencies [fecc76a]
- Updated dependencies [090b7b8]
- Updated dependencies [090b7b8]
- Updated dependencies [8e9abd6]
- Updated dependencies
- Updated dependencies [e67c224]
- Updated dependencies [c32d45c]
- Updated dependencies [b2a06e1]
  - @expressots/micro@4.6.2
  - @expressots/shared@4.6.2

## 4.6.1

### Patch Changes

- 0aadd6c: A response that fails halfway is ended, and every thrown value is an error. No application has to change.

  - With exception filters on, a handler, stream or interceptor that fails after part of the answer is out no longer leaves the connection open. The filters are asked first, as before, then the connection is closed, as it is without filters. The same goes for a filter that begins an answer and throws, or calls `context.next()`.
  - With filters on, an answer that is still being sent is not cut off: one a filter streams, or one a handler goes on with after `TimeoutInterceptor` gave up. It is ended once nothing has been sent for a minute.
  - `throw undefined`, `throw null`, `throw "route"` and `throw "router"` in a handler, an interceptor or a middleware class are the 500 of any unexpected error, in `micro()` too. They were a 404, or went on to the route. `next("route")` still goes on to the next route.
  - A middleware in `when()` or `unless()` that rejects is answered as an error.

- eb2a4c3: A result with a `then` is awaited like a promise, whatever its class, so an application works with any library's promises, also where a tool has replaced the global `Promise` or `Response`. In v5 this holds for all that `@expressots/core/next` calls; in v4 for lifecycle hooks, log transports, event handlers, upload filters and the condition of `unless()`.
- 636a266: v5 preview: `createApp(modules, { authenticate })` also takes a plain function, `(request, env) => ({ details, roles })` or `undefined` for no caller. It answers as a class with the same method does, and a 401 names `Bearer`. Write a class, as before, to `inject()` a provider or to name another `scheme`.

  A class with no `authenticate()` method now stops the start of an application with guarded routes (EXP1007) instead of answering 500. So does a class that cannot be told from a function: a bound one, or one compiled to ES5 whose `authenticate` is a field and that has no decorator. Mark it `@provideSingleton()`.

- 5b17744: v5 preview: a result of `authenticate()` without `details`, or an error it returns, is refused, with an error that names the fix.

  An object says who is calling when it has `details`. For one without, such as `{}`, a `Response` or a user object returned as it is, and for an error that is returned, the request is a 500, and the log names the authenticator and the fix (EXP4016): return `{ details, roles }`, or `undefined` for no caller, and throw an error. `{ details: undefined }` is a caller, and `undefined`, `null`, `true` and a string are no caller: 401.

- 9e43f87: When a provider extends a class without a decorator, such as one from a library, the error now names the provider, who asked for it and the fix, with code EXP1002. Before, it was `Missing required @injectable annotation in: r.`, with the shortened name of the library's class alone. A bound class that has no decorator itself, and a property with `@named()` but no `@inject()`, get the same. The old words are still in the message, and nothing that resolved before is refused.
- 84f0d34: `expressots check`, `inspect` and `upgrade` tell the truth about a project that is on v4 and v5, and about one they cannot read.

  - `check` covers both halves in one run, also with `--json`: `ok` is both, `v4` has the outcome of v4's half, and `error.half` says where a failure is. It exits with 1 if either fails. Before, it checked v5's half alone and passed when v4's was broken.
  - `check` of a v4 project uses the `tsx` of the project, so a globally installed `expressots` works where `PATH` has none.
  - `inspect` lists the routes still on v4 too, in the JSON as `v4.routes`, and names the v5 route that answers instead where there is one (`answeredBy`).
  - `upgrade` no longer says "Every module is on v5 already" when it found no module: it says where it looked. For `expressots.config.ts`, `package.json` and `tsconfig.json` that do not parse it names the line. It exits with 2.
  - A check run of `@expressots/core` reports the routes the application registered, as `served`, when `EXPRESSOTS_CHECK_ROUTES` is `1`: `inspect` sets it.

- 8fd0c05: Answers of the render features end, and a failure is described in the log instead of the answer. No application has to change.

  - `RouteRegistry.register()` takes the method in any case: `get` and `GET` of a path are one route.
  - `StreamingRenderer`: when a page's stream fails after part of it was sent, the connection is closed, so the client sees that the page broke off. When it fails before that, the client gets a well-formed 500.
  - `/__views` and the routes below it answer a failure with a fixed sentence, and log the error with its route.
  - `checkHealth()`: a check that throws has a fixed `message` in its result, and the log has the provider and the error. A `message` the provider returns itself is kept.
  - The examples for filters, interceptors and health checks send the message of an `AppError`, and a fixed sentence for any other error.

- bce0ca9: An asynchronous binding in a custom scope, such as a class with `@provideInScope(X, "batch")` whose dependency is created asynchronously, is tried again after it failed. Before, the scope kept the failed promise, so every later request got the same error until `clearScope()` ran or the process ended. A singleton does this already.

  What succeeds is kept as before, and an attempt made after `clearScope()` stays when an earlier one fails.

- f921982: feat(core): `describe()` of a v5 application gives its `maxBodySize`, beside `prefix`, and the `scheme` its 401 names in `WWW-Authenticate`, beside `authenticator`
- b5d4ba3: A singleton that is created asynchronously and fails no longer ends the process when the caller of `getAsync()` handles the error. The next `getAsync()` tries again. When nobody handles the promise, Node still reports the error.

  The same holds for a property that fails while the arguments of the constructor are awaited, and for an `unbind()` that was refused because the singleton was not ready yet. A constant whose asynchronous activation fails keeps its value for the next try; it was `null`.

- 6d0f4e4: Two errors of the container get a code, who asked, the reason and the fix. The old sentences stay in the messages.

  - `EXP1013` (new): "Ambiguous match found for serviceIdentifier". It lists the bindings that match, and says to remove all but one or to name them for `@named()`.
  - `EXP1002`: "The number of constructor arguments in the derived class ... must be >= ...". It names the base class and the parameter that needs `@unmanaged()`. The title of `EXP1002` is now "Dependencies of a class cannot be read", which covers all its cases.

- 6d0f4e4: A development warning with `EXP1002` names a constructor parameter that is `undefined` only because the class it extends has `@unmanaged()` on its own parameter at that place. Nothing said so before. What the container passes does not change: the parameter stays `undefined` in 4.x, and ExpressoTS 5.0 will refuse it.

  The warning is given once for each class and parameter, with who asked and the fix, and not in production. To end it, put `@inject()` on the parameter, or `@unmanaged()` if it is meant to be `undefined`, as in `constructor(size?: number)`.

- 6d0f4e4: A `@postConstruct()` hook that fails is always an error. One that threw something other than an `Error`, such as a string, was ignored, and the provider counted as ready. An async hook that rejects now gets the same error as one that throws: `@postConstruct error in class Database: <message>`. What the hook threw is in the error's `cause`, with its type and stack. Code that compared the error of an async hook with the one it threw has to look at `cause`.
- 6d0f4e4: `@optional()` and `@tagged()` compile on a property, where they already worked at run time: `@inject(Cache) @optional() cache?: Cache`.
- b5d4ba3: The development warning `EXP1002` also names a constructor parameter that gets the argument of another one, because the class it extends has `@unmanaged()` on its own parameter. With `constructor(@unmanaged() size: number)` in the base class and `constructor(date: Date, clock: Clock)` in the class that extends it, the `Clock` arrives in `date` and `clock` is `undefined`. Nothing said so before.

  What the container passes does not change in 4.x, and ExpressoTS 5.0 will refuse such a parameter. To correct it, put `@inject()` on the parameter that the warning names.

- b5d4ba3: `@targetName()` compiles on a constructor parameter, the only place where it works.
- 706b5f5: When a v4 application does not start because of its environment, the error has the code `EXP4008`, and `expressots check --json` reports it with the names of the missing variables. It said "The application exited with code 1 before reporting a result."

  - This covers a missing `.env.{environment}` file, a `required` variable without a value in CI or with `skipFileLoading`, and one without a value in the file or in `process.env`. The message says who asked, why and how to fix it, and never shows a value. A missing file now also names the `required` variables that have no value yet.
  - The errors keep their names (`EnvFileNotFoundError`, `CIEnvValidationError`, `EnvValidationError`) and are a `FrameworkError`, with `code` and `details`. When the files of several environments are missing, the error is an `EnvFileNotFoundError` too, and names first the file this start needs.
  - An error while `bootstrap()` reads its configuration is reported by a check run too.
  - The texts are new. Code that compares the message should compare `error.code`.

  Nothing changes in when an application starts or fails.

- 9dfe0f9: An application without a `.env` file can use `required`. With `envFileConfig: { required: ["DATABASE_URL"], validateFile: false }` and no `.env.{environment}`, `bootstrap()` starts when `process.env` has a value for every required variable. It refused, and named them all as missing. With `validateFile: false` and `validateValues` on, as it is in production, it also refused when nothing was `required`.

  - Without `validateFile: false` a missing file stops the start as before. The error now names `validateFile: false` as the way out for an application that has no file on purpose.
  - When a variable has no value and there is no file, the error says so, and names only the variables without one.

- bce0ca9: The description of `EXP1002`, in the catalogue and in `llms.txt`, says that a parameter without `@inject()` can also get the argument of another one.
- 5b17744: The summary of EXP1007 says that `createApp()` "has no authenticate it can use". The code also stands for a class or function that `createApp()` cannot use, not only for a missing one.
- eb2a4c3: `@expressots/core/next`: an error thrown while a schema checks `query`, `params` or `headers` is always answered, also in a route that reads a body.

  - An `authenticate()` result that is no object, such as `true`, is no caller, and the route answers 401. Return an object: `{ details, roles }`.

- f10d4f2: Exception filters (`setErrorHandler({ enableExceptionFilters: true })`) answer every error, and are asked once for each. No application has to change.

  - `throw "text"`, or any other value that is not an `Error`, is answered as an unexpected error: a 500 problem document from the framework, with nothing of the value in production. Error suggestions failed on such a value, and the caller got Express's HTML page. A filter still receives the value as it was thrown.
  - A filter named in `@UseFilters()` that sends nothing was asked again as a global one. The order is as before: the method's filters, the controller's, the application's global ones, the framework's.
  - `context.next(error)` in a filter leaves the error to the next filter, and to the framework after the last one, as sending nothing does. It closed the connection, or answered with Express's page. `context.next(otherError)` goes on with that error.
  - With `problemJson: true` as well, broken JSON in a body is a 400, the document `problemJson` alone answers with. So is any 4xx that middleware raises for the client (`expose: true`), a body over the size limit (413) for example. It was a 500. Without `problemJson` it still is.

- 5b1d035: Limits given to `Middleware.upload()` now count for `@FileUpload()`; an upload above them is refused with 400.

  - The answer is the one a limit in the decorator gives, `{ "error": "File too large" }` for `fileSize`. All limits count: `fileSize`, `files`, `fields` and the others.
  - A limit in the decorator wins over the global one of the same name. To let one route take more, give it its own: `@FileUpload({ fieldName: "video" }, { limits: { fileSize: 500 * 1024 * 1024 } })`.
  - Look at the limits in your `Middleware.upload()` before you update, if you have uploads above them. A limit that multer refuses, such as `1.5` or `"10mb"` with multer 2.5, answers every `@FileUpload()` with 400 and is logged.
  - Nothing else is taken from there: `destination` has no effect on `@FileUpload()` in v4, and the comments that promised it are corrected. 5.0 will use it.

- bce0ca9: The comments of `IGuardCache` and `GuardCache` say that a cache of your own has to implement `IGuardCache`. A class that extends `GuardCache` is taken for the built-in cache, and none of its methods is called. This is so since 4.6.0 and does not change in 4.x.
- bce0ca9: The development warning about `enableCaching` and the comments of that option, of `IGuard` and of `@Guard()` say where `cacheable` counts: in `@Guard()` for a guard passed as a class, and in a `cacheable` property for one passed as an instance. They said `@Guard()` alone, which does nothing for `@UseGuards(new MyGuard())`.
- 343afe1: Comments about guards say what works. The examples of `combineGuards()` and `whenGuard()` pass `RequireRole("admin")`, a guard, where they passed the decorator `RequireRoles("admin")`, and the example of `RoleGuard` no longer calls the class without `new`.

  The development warning about `defaultGuardPriority` and the comment of that option say where a priority counts: in `@Guard()` for a guard passed as a class, and in a `priority` property for one passed as an instance.

- eb2a4c3: A body that cannot be read, and an error thrown behind an interceptor, are always answered, also when the application awaits something else first. The promises of `ctx.body()`, of a request's own `json()` and its siblings under `serve()`, and of an interceptor's `next()` can be kept and awaited later. Return or await `next()`: an error of the handler is not seen otherwise.
- 5b17744: v5 preview: `bootstrap()` and `shutdown()` run once per instance. An instance that two tokens name, as one `useValue` listed twice or an application-scoped factory that gives `inject()` of another provider, had each called once per token.
- bce0ca9: A provider whose `shutdown()` throws `null`, or rejects with it, no longer keeps the providers after it from being shut down. The log line says what was thrown when it is not an `Error`, where it said `undefined`: `Failed to execute shutdown for Db: pool is busy` for `throw "pool is busy"`. The same holds for `bootstrap()`, and the start then fails with the value that was thrown.
- e4a6a86: The comments of `loadEnvSync()` show it in `src/env.ts`, the first import of `main.ts`. Below the imports, where they showed it, it runs too late for a constant at the top of a file.
- cf18d3b: `loadTest()` and `stressTest()` no longer report a run that measured nothing as a success. When the process paused for longer than `duration` before the first request, nothing was sent, `errorRate` was 0 and `maxErrorRate` passed.

  - Every worker whose ramp-up delay ends within `duration` sends at least one request, and the first worker always sends one.
  - `concurrent` below 1 is refused with an error that says what to set. It gave a result with 0 requests that passed.
  - `stressTest()` with `startConcurrent: 0` begins at `stepSize`. The step with 0 workers passed without a request and is no longer in `results`.
  - `maxP95`, `maxP99` and `maxAverage` fail when no request succeeded, with `actual: "no successful request"`. They passed, because the response times are 0 then. The summary says that there are none and no longer prints 0 ms.
  - `stressTest()` gives `breakingPoint: Infinity` when every step passed, and prints "not reached". It named `maxConcurrent`, a load that had passed or was never tried. The type is still `number`; `JSON.stringify()` writes `Infinity` as `null`.

- 343afe1: An own guard cache is told when a request ends. An application that binds its own `IGuardCache` gets `clearScope(scope)` once for each request it was given a scope for, when the response of that request closes: answered, refused, failed, or left by the caller. After that the scope is not used again, so a guard that ends later stores nothing.

  A scope is one request's alone, an opaque string, as the comments of `IGuardCache` now say. An error in `clearScope()` is logged with the name of the cache's class and changes no answer. A cache that lets its entries expire by itself keeps working. Nothing changes for the built-in cache.

- bce91b0: `this.Middleware.add({ path, middlewares })` runs its middleware for the requests of its path with every way of writing the global prefix and the slashes: `/admin`, `admin` and `/admin/` are the same path, `/api`, `api` and `/api/` the same prefix, and a path that begins with the prefix, such as `/api/admin`, is taken as it is written too. It runs once for a request.

  After this update a middleware may run that did not run before, so look at the paths you gave to `this.Middleware.add()`. An entry whose `path` is empty or missing was skipped before; it now runs for everything below the prefix.

  - A path that fits no route is named at every start, with the nearest route (`EXP4014`). `expressots check` lists it.
  - A path Express cannot read, such as `/files/*`, stops the start with an error that names it (`EXP4014`).
  - The routes, the status of `@Http()`, `micro()`, `createMicroAPI()` and lazy modules read the prefix the same way.
  - An error of an `async handler()` is given to the error handler.

- 78165bd: The numbers of `PerformanceInterceptor` stand per route. All calls of `@Get("/:id")` in `@controller("/items")` are one entry, `GET /items/:id`, with the average of the route. Each address had an entry of its own.

  - If you read `getMetrics()["GET /items/1"]` or `getEndpointMetrics("GET /items/1")`, read `"GET /items/:id"` now. The key of a route without a parameter is unchanged, `GET /items`, and has no global prefix, as before.
  - The path is the key as the route declares it: `GET /files/*path`, `GET /items{/:id}`, and with the backslash where you escape a character.
  - `/items`, `/items/` and `/Items` are the same route, and count in the same entry.
  - The warning about a slow call still names the address that was called.
  - Without a matched Express route, for example when you call the interceptor yourself, the key is the controller and its handler: `ItemsController.findOne`.

- 4d9c99a: The default `PermissionService` logs once that it is not implemented, and keeps nothing per user.
- 106088a: The comments of `RequirePolicy()` say what a policy really gets, and those of `@UseGuards()` which guards run. Nothing changes at run time.

  - `resource.owner` is marked `@deprecated`: it was never filled, so a policy that compares it with `user.id`, as the old example did, refuses every owner. Use `RequireResourceOwner("id")`, which asks the principal's `isResourceOwner()`, or compare the owner in the service after it loads the resource.
  - `user.roles` only ever contains `admin`, `moderator` and `user`. For another role use `RequireRole()`.
  - The new example lets a department in during office hours (UTC).
  - `@UseGuards()` on a method adds to the guards of the controller. The comment said that it replaces them. Lower priority runs first, and the priority in `@Guard()` counts only for a guard passed as a class: an instance, such as `RequireRole("admin")`, has its `priority` property, or 100.

- e4a6a86: A warning, `EXP4010`, says when the overrides of a middleware preset drop its rate limit. `applyPreset("api", { security: { cors: {...} } })` replaces the preset's `security` as a whole, so the limit of 100 requests a minute was gone without a word.

  - What is applied does not change. The warning names the preset, what is lost and the lines to write: `rateLimit: { windowMs: 60_000, max: 100 }` in that `security` keeps the limit, and `rateLimit: false` says it is meant and ends the warning.
  - It covers the preset's CORS settings, helmet options and custom middleware too, when the overrides leave them out.
  - It is printed once per start for each preset, and `expressots check --json` lists it under `warnings`. It is logged in every environment.
  - The fix text of `EXP4005` names the rate limit for a preset's overrides.

- f10d4f2: The framework's own 401 carries `WWW-Authenticate: Bearer`, and its 401 and 403 carry `Cache-Control: no-store`. A header the application has set on the response stays, so set `WWW-Authenticate` there to name another scheme. An answer your own handler or filter writes is not changed.
- 0aadd6c: A 403 of the framework's guards says `Access denied`, and no longer names the role, the permission or the error behind it. `RequireRoles`, `RequirePermissions`, `RequirePolicy` and `RequireOwnership` write that to the log: `RoleGuard refused GET /reports: requires one of: admin`. A refusal is logged as a warning; a policy that throws, or a principal without `hasPermission()`, as an error.

  A client or a test that compares the exact text of a 403 (`Requires one of: ...`, `Missing permission: ...`, `Permission check not available: ...`, `Policy evaluation failed`, `Policy evaluation error: ...`, `Not resource owner`) has to compare the status instead, or `Access denied`. A text your own guard gives with `GuardResult.deny(AppError.forbidden("..."))` is sent as before.

- Release v4.6.1
- f921982: fix(core): in a v5 application, roles that are no array count as none, and what authenticates, guards or answers may be typed as a `PromiseLike`

  - `roles` of an `Identity` that are no array now count as no roles, and in development the application says so once, naming the authenticator and the fix. If a provider of yours returns `roles: "admin"`, return `roles: ["admin"]`.
  - `Authenticator.authenticate()` and a guard's `check()` accept a `PromiseLike` in their types, such as an ORM's query. Both were awaited already. Handlers and interceptors already accepted any value.

- b473857: `SecurityContext` loads again when it is asked for another user, and `SecurityContext` and `ISecurityContext` are deprecated.

  - `preload(userId)` for another user first drops what the instance holds, permissions added with `addPermission()` too, then loads. A load that ends after another user's began adds nothing. With one user per instance nothing changes.
  - In development a warning says, once, that an instance was asked for a second user, and what to use instead.
  - Instead of `SecurityContext`, ask `IPermissionService` with the user's id (and the tenant's), or answer from the principal's `hasPermission()`, loaded in your AuthProvider's `getUser()`.

- ca787a1: A provider whose `bootstrap()` still runs after 10 seconds is named in the log, once: the start waits for it. The texts about the start of a v4 application now say that the port opens before `postServerInitialization()` and the providers' `bootstrap()`, and how to be ready first: `await this.getRequestListener()` in an override of `listen()`, before `super.listen()`. They also name what differs then.
- 1cf413e: The start names a protection that is missing. When an application asks for one and does not have it, its log says so at every start and in every environment, production included, with a code, the reason and the fix. Every application still starts, and what is applied does not change.

  - `EXP4011`: `security()` or a preset asks for `helmet`, `cors` or `express-rate-limit`, and the package is not installed. The warning has the `npm install` command. It replaces the line "helmet not installed", which only development showed.
  - `EXP4012`: the `csrf` option of `security()` does nothing. It is deprecated: add a CSRF package with `this.Middleware.add()`, or set cookies with `SameSite` and check the `Origin` header.
  - `EXP4010`, for the overrides of a preset that drop its rate limit, is logged in every environment too.
  - `EXP4013`: a class is registered with a custom scope, as in `@provideInScope(X, "tenant")`. It has one instance for the whole application, and the warning names every such class. Controllers are not among them: they are new for each request. `provideInScope` is deprecated and its documentation says so: use `@provideSingleton()`, and pass a tenant's or user's id in each call.
  - Each is logged once per start, at `WARN`, and `expressots check --json` lists it under `warnings`. In tests it is logged once per process. `EXPRESSOTS_DEV_WARNINGS=off` does not turn these four off: fix the cause, or write `headers: false`, `cors: false` or `rateLimit: false` if it is meant.
  - `startupWarning()` is exported beside `devWarning()`, for a warning that belongs in every environment.
  - `setupAuthorization()` binds its default `IPermissionService` as a singleton. It was one instance before too.

- f921982: v5 preview: `app.stop()` stops what has started, all of it, and once.

  - It calls `shutdown()` only on providers the start got past: those whose `bootstrap()` finished, and those without one. Before, a provider whose `bootstrap()` had failed or never ran was shut down too. A `bootstrap()` that fails now has to close what it had opened itself.
  - A `shutdown()` that throws no longer keeps the providers after it from stopping. `stop()` goes on and then rejects with `shutdown() failed: Database, Cache.`, the first error as its `cause`.
  - Called during the start, it lets the `bootstrap()` that is running end, calls no other, and stops what had started. `start()` then rejects.
  - A second call runs no `shutdown()` again.
  - Before any start, it calls nothing, and the application does not start any more. `createTestApp()` starts every application it makes, so its cleanup closes what it did.

  A `bootstrap()` that hangs keeps `stop()` waiting too. After a signal, `serve()` then ends the process with status 1 when `shutdown.timeout` is up, and no `shutdown()` has run; before, all of them ran at that point, also of providers that had not started. Give a `bootstrap()` that can hang a time limit of its own.

- c0283f6: `createTestApp()` says what its options do. No test has to change.

  - `skipModules` and `enableLogging` are deprecated. They never had an effect, and setting one now logs a warning, once (EXP4015). To keep a dependency out of a test, replace its provider with `mockProviders`. To log requests in tests, call `this.Middleware.logger({ disableInTest: false })` in the application, or use `requestLog()` in v5.
  - `{ shutdown: true }` for an application without `stop()` is refused with EXP4015, which names the application, the reason and the fix. It was an `Error` without a code, and Jest could not print it: `AppExpress` holds back all output until it listens. A start that fails before that now gives the output back.
  - The comments of the testing types say what happens. Among them: `attach()` sends no file, `createTestDatabase()` is in memory whatever its `type`, and `expectBody()` compares an object by the properties you give.

- 54b48d8: The testing helpers accept the classes people have.

  - `mockProvider`, `createMockObject`, `app.get`, `app.isBound`, `app.overrideProvider` and `mockProviders` take a class whose constructor has typed parameters. `constructor(private repo: UserRepository)` was refused with TS2345 ("Type 'unknown' is not assignable to type 'UserRepository'").
  - `mocks.UserRepository.findById` and `createMockObject(UserRepository).findById` compile, and a method that no dependency has does not. What `createMockObject()` returns can be given to a constructor that asks for the class.

  A test application that fails to start leaves nothing open. When a provider's `bootstrap()` throws, `createTestApp()` closes the HTTP server and rejects with the same error. The server stayed open and there was no `cleanup` to call, so the Jest process did not end.

  `createTestApp(App, { shutdown: true })` is new: `cleanup()` then stops the application as a signal does. It runs the providers' `shutdown()` and the application's `serverShutdown()`, once, closes the server and removes the signal handlers, so a pool or a timer does not keep the test process open. A start that fails shuts down what had started. Without the option `cleanup()` closes the server alone, as before; 5.0 will do all of it by default. The option needs `@expressots/adapter-express` 4.6.0 or later.

- bce91b0: The fix of the `EXP4012` warning and the documentation comments name `this.Middleware.add()`. They named `addMiddleware()`, which the type of `this.Middleware` does not have.
- 0aadd6c: A request that cannot be read is answered with a sentence that says what to do.

  - The `detail` for broken JSON, an unknown charset and an unknown `Content-Encoding` is a fixed text instead of the parser's message, and no longer repeats what was sent. The statuses are the same.
  - With exception filters on, a path parameter that cannot be decoded, as in `/users/%zz`, is a 400 problem document. It was a 500.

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

- 140c754: A request on Node costs less of the server's time, with `micro()` and with `@expressots/core/next`. The API and an application's answers are as they were.

  - The URL is parsed only when the parser would change something in the target or the `Host`, or when code asks for more than `href`, `pathname` and `search`. Everything else goes through the parser as before, and a malformed one is still a 400.
  - `request.headers.get()` reads what Node parsed. A `Headers` is built for anything else, such as iterating over them.
  - Where the authenticator, the guards and the handler answer without a promise, the adapter writes the answer at once. `app.handler` still returns a promise.
  - A fetch function given to `toNodeHandler()` or `serve()` that throws, or returns no promise, no longer ends the process: a `Response` is sent, anything else is a 500.

- 7ff1cc4: A Worker on `@expressots/core/next` or `@expressots/micro` is smaller, and does less for each request once bundled. Three routes on the v5 API take 16.23 KiB gzip as Wrangler builds them (16.89 before) and 12.40 KiB minified (12.96 before); the same routes on `micro()` alone take 7.78 KiB (8.14 before). The API, the error codes with their `requestedBy`, `why` and `fix`, and the answers are as they were.

  - `describe()` now shows a guard or interceptor whose class has no name as `(anonymous)`, as it does for a provider. It was an empty string.

- f10d4f2: The 400 of a failed validation no longer repeats the value. Each entry of `errors` keeps the field, the rule (`code`) and the message, for class-validator, zod and yup.

  - `received` is gone from the entries. `onValidationError` and `HelpfulErrorFormatter.formatCustom()` still get it, on the server.
  - Where a library's own message ends with the value, that end is left out: yup's ``age must be a `number` type`` and zod 3's `Invalid enum value. Expected 'free'`. A message your schema sets is sent as written.
  - When a transform fails with a `SyntaxError` or a `TypeError`, as `JSON.parse` does, the message is `Validation failed unexpectedly`.

- Updated dependencies [eb2a4c3]
- Updated dependencies [eb2a4c3]
- Updated dependencies [5543f24]
- Updated dependencies
- Updated dependencies [5b17744]
- Updated dependencies [f921982]
- Updated dependencies [140c754]
- Updated dependencies [7ff1cc4]
  - @expressots/micro@4.6.1
  - @expressots/shared@4.6.1

## 4.6.0

### Minor Changes

- a0ce887: An application's own filter for all errors, or for one of the framework's error classes, is now asked before the framework's filters. An application that has such a filter today will see it answer for the first time.

  - **Who sees a difference:** an application with `enableExceptionFilters: true` and a global filter with `@Catch()`, `@Catch(AppError)`, `@Catch(NotFoundError)` or `@Catch(ValidationErrorClass)`. The framework's filters came first and always sent an answer, so such a filter was never asked, and an error tracker written that way received nothing.
  - **Look at what that filter sends.** With `@Catch()` or `@Catch(AppError)` it now also gets a guard's 401 and 403. One that always sends 500 turns them into 500: send `exception.statusCode` for an `AppError`.
  - **To keep the old answers,** let the filter send nothing: the framework then answers as before. For some errors only, `return` before answering, for example `if (exception instanceof AppError) return;`. To be asked for nothing, as until now, remove the filter.
  - The order is: the filters of the method, of the controller, the application's global ones, the framework's. Within each the closest type goes first. A filter that throws is logged and the next one is asked.
  - A filter named in a `@UseFilters` stays with its route: on other routes it still does not take over errors the framework has a filter for. A filter whose `@Catch(...)` names both a class and its parent is asked once per error.
  - An application without filters of its own answers as before.

- a0ce887: A class with two decorators that register it, such as `@provide(X)` and `@controller("/x")`, now stops with `EXP4009`, which names the class, both decorators and the one to remove: "remove @provide(X): @controller() registers it". Before, it stopped with "Cannot apply @fluentProvide decorator multiple times" or "Cannot apply @injectable decorator multiple times".

  It covers `@controller`, `@provide`, `@provideSingleton`, `@provideTransient`, `@provideInScope` and `@Provider` in any order, and `@injectable()` below one of them. `expressots check` shows the code, and `expressots check --json` has it with the fix.

- 107d77d: `@expressots/core/next` exports `FrameworkError` and `errorTypeUriForStatus`, so a package built on the v5 preview reports its failures as the framework does. New preview codes: EXP1011 (sign-in is not configured), EXP2007 (sign-in refused) and EXP2008 (sign-in provider failed). They are for packages that sign users in; nothing in this release raises them. The v5 Worker's bundle does not grow.
- cc22131: The v5 preview in `@expressots/core/next` has guards and the principal, interceptors and events.

  - **Authentication:** `createApp(AppModule, { authenticate: JwtAuth })` names a provider that says who is calling, once per request and only on guarded routes. A public route never pays for it.
  - **Guards in a route's options:** `{ guards: [requireRoles("admin")] }`. The handler's `principal` is typed by the route's guards (`Principal<T>`); a handler that reads it on a route with no guard does not compile. Built in: `requireAuth`, `requireRoles`, `combineGuards` (all of them, as in v4), `anyGuards`, and `defineRoles(["admin", "editor"] as const)` so a misspelled role does not compile. A guard class can `inject()`.
  - **The principal is plain, synchronous data** (`details`, `roles`, `isInRole()`), so a missing `await` cannot let a caller through as v4's `isAuthenticated()` can. A guard is `{ name, check(context) }`.
  - **Deny by default:** guards in `createApp` apply to every route, and `public: true` opens one explicitly. In development, a write route that no guard protects is reported at start.
  - **Refusals:** 401 with `WWW-Authenticate` (EXP2005) when there is no caller, 403 (EXP2006) when the caller is refused, both with `Cache-Control: no-store` and never naming a role. Guards run before a route's schemas. A guarded route with no authenticator stops the start (EXP1007).
  - **Interceptors:** `intercept(context, next)` around a handler, with `next` a plain function, from `createApp`, the controller and the route, outermost first; they see the route, the checked input and the principal.
  - **Events:** as in v4, a class marked `@onEvent(EventClass)` implements `EventHandler` with `handle(event)`, and is listed in a module; `inject(EventEmitter)` publishes. `emit()` awaits listeners in priority order and keeps going past a failing one; `emit(event, { defer: true })` runs them after the response, through `waitUntil` on Workers. A handler made per request stops the start (EXP1008). `on()` writes a listener as data.
  - **`describe()`** lists each route's guards, interceptors and `public`, the authenticator, and the listeners.

  A guarded route costs about what Hono's `bearerAuth` route costs, and 4 to 5 times less than NestJS with a guard. Without a socket, a v5 route costs within 0.3 µs of the same `@expressots/micro` route.

- 42f534b: A preview of the v5 API in `@expressots/core/next`: the data core, the container and `createApp`.

  - **An application is data, written with v4's names.** Controllers, routes, modules and providers are plain, frozen records. `@controller`, `@GET` / `@POST` / `@PUT` / `@PATCH` / `@DELETE`, and `@provide()` / `@provideSingleton()` / `@provideTransient()` record them; `createModule([...])` and `combineModules()` group them; `defineController()` builds a controller as data. The decorators work in both modes, standard and `experimentalDecorators`, and need no `reflect-metadata`. In both, the compiler checks a handler against its route's schemas. Names follow one rule: what you call is camelCase, types are PascalCase with no `I` prefix, and HTTP methods are spelled as HTTP spells them (`delete` cannot name a function).
  - **A route's handler receives one object**, `{ body, params, query, headers, cookies, request, env }`, with the names of v4's parameter decorators (standard decorators have none). Headers and cookies are read only when a handler asks. Each part is checked against the route's schema (any Standard Schema library, such as zod) before the handler runs; a failure answers 400 with v4's validation problem document, each error naming the part it is `in`. A value is sent as JSON with the route's `status`, a `Response` as it is, and `undefined` as 204.
  - **The container:** typed tokens (`token<string>("API_KEY")`) and `inject()` in fields or constructors. As in v4, `@provide()` binds a class without a module listing it, created per request; `@provideSingleton()` makes it once per application, and `@provide(Token)` binds it to another token. A controller lives once per application unless it injects something made per request, and is then frozen, so a handler cannot keep one caller's data for the next. Every application-scoped provider is created when `createApp()` runs, so a wiring mistake stops the start with a coded `FrameworkError`: nothing provides a dependency (EXP1001), a singleton injects a request-scoped provider (EXP1003), a cycle (EXP1004), `inject()` outside the application (EXP1005), a token provided twice (EXP1006). Tests replace providers with `createApp(..., { overrides })`.
  - **Life cycle:** `createApp()` does no I/O. `app.start()` runs the providers' `bootstrap()` (v4's `IBootstrap`, here `Bootstrap`) in dependency order; `serve()` from `@expressots/micro/node` calls it before listening, and the handler calls it on its first request on Workers and in tests. If it fails, requests answer 503 with code EXP4003 until a restart. `app.stop()` runs `shutdown()` in reverse.
  - **Errors:** `throw new AppError(message, StatusCode.NotFound)`, as in v4; `StatusCode` is a plain object a bundle leaves out when unused.
  - **`app.describe()`** returns the application as versioned, JSON-safe data for `check`, `inspect` and Studio: routes, modules, providers, who needs whom, and where each was written. It never contains a provider's value.

  It runs on Node, on Workers without `nodejs_compat` (tested in workerd), and with no compiler for the data style. A v5 route costs about the same per request as the same `@expressots/micro` route.

- 91ae829: Two fixes in the v5 preview, `@expressots/core/next`.

  - **A controller's fields cannot carry one caller's data to the next.** A controller made once per application was frozen one level deep, so an array, object, `Map` or `Set` in a field was still shared, and writable, between requests. `createApp()` now stops with a new code, EXP1010, and names the field. Use a local variable, or keep the state in a `@provideSingleton()` provider; for a constant, use a `const` outside the class or `Object.freeze()`. What a controller injects is not affected, nor is a controller made per request. JavaScript hides `#private` fields from the check and from the freeze, so keep no state in one.
  - **`status: 204`, `205` or `304` on a route answers with no body.** A handler that returned a value there answered 500. The value is now dropped. A `Response` the handler returns is still sent as it is.

- d4b8996: `createTestApp()` from `@expressots/core/testing` also takes a v5 application, made by `createApp()` from `@expressots/core/next`. A test written for v4 changes `createTestApp(App)` to `createTestApp(app)`; its requests, assertions, `mockProviders`, `env`, `snapshotRequest()` and `loadTest()` stay.

  - `autoCleanup` is off for a v5 application unless you pass `true`, so `createTestApp(app)` works inside `beforeAll`, where Jest accepts no further hook: call `cleanup()` in `afterAll`. For v4 it stays on.
  - Requests are answered in process, with no port: about 67 µs each, against 258 µs over a socket.
  - Each call makes the application again from its modules and starts it, so tests do not share state, and an application that failed to start in one test starts in the next. `cleanup()` waits for `waitUntil()` work, then runs `shutdown()`.
  - Where v5 answers differently, so does the test: a `@POST` answers 200 unless its route names a `status` (v4: 201), and every error is a problem document.
  - What a v5 application does not have (an HTTP server, `overrideProvider()` after the start) throws `EXP4007`, which says what to use instead.

  The testing entry does not load the v5 API, and the v5 API does not load the testing entry. A request timeout is now reported as `Request timed out after …` under Jest too, for v4 and v5.

- e5fb049: `defineEnv(schema)` in `@expressots/core/next` checks the environment variables a v5 application needs and returns them typed: `export const env = defineEnv(z.object({ DATABASE_URL: z.url(), PORT: z.coerce.number().default(3000) }))`. The schema is any synchronous Standard Schema.

  - A missing or wrong variable stops the start with a new code, EXP4008, which names every one at once and where to set it. No value is ever shown, nor the schema's own messages or an error it threw, since they can repeat one.
  - An empty variable (`PORT=`) counts as missing, so the schema's default applies.
  - It reads `process.env`; on Workers, pass the bindings as the second argument. `.env` files are read by Node's `--env-file-if-exists`.
  - To inject it, use what exists: `token<typeof env>("ENV")` and `{ provide: ENV, useValue: env }`, which a test replaces with `mockProviders`.

  An application that does not call it carries none of it.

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

- v5 preview, expressots upgrade and six security fixes for v4
- a980a73: `serve()` from `@expressots/micro/node` starts an application that has a `start()` method before it listens, and stops one that has `stop()` after the server closes. If `start()` fails, `serve()` rejects and no port is opened; if the port cannot be taken, a started application is stopped again. This is what the v5 API in `@expressots/core/next` will use for providers' `bootstrap()` and `shutdown()`.

  `@expressots/core` now depends on `@expressots/micro`, which has no dependencies of its own, as the base of the v5 API. The test that keeps micro's problem documents equal to core's moved into core, so micro no longer depends on core in development.

- e2347d2: What a handler returns, in `micro()` and in `createApp()` from `@expressots/core/next`:

  - **Changed: a returned string is sent as `text/plain; charset=utf-8`**, not `text/html`: a string that quotes the request could run a script in a browser. To send HTML, return `new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } })`.
  - **A route's `status` holds for everything it returns but a `Response`**, which has its own. A string and an empty result ignored it: `status: 201` answered 200 and 204. Bytes, a `Blob` or a stream under a `status` were sent as JSON; they are now the body. With no `status`: 200, or 204 when nothing is returned.

  `expressots upgrade` reports a route that returns a string (`string-html`), and no longer reports `status-default` for a v4 `@Post` that returns a string or nothing, whose 201 now carries over. `expressots new --target cloudflare` describes strings as text in its `AGENTS.md`.

- 613313a: In the v5 preview (`@expressots/core/next`) a misspelled option is no longer ignored. `@DELETE("/:id", { guard: [Roles.require("admin")] })` compiled, started and left the route open; now:

  - **It does not compile:** an unknown name in the options of `@GET` … `@DELETE` and of `defineController()`'s routes is reported where it stands, "Did you mean to write 'guards'?". Options kept in a const or spread in are checked too, and type the handler as before.
  - **It does not start:** `createApp()` refuses an unknown name in a route's options, `@controller()`, `defineController()` and its own options with EXP4006, which names the route or class, the name, and the nearest one there is. `expressots check`, tests and `npm run dev`, which do not check types, all show it.

  A function of your own that is generic over a route's options and passes them on (`<O extends RouteOptions>(options: O) => GET("/", options)`) no longer compiles: take `RouteOptions`, or call the decorator directly.

- 654c544: `@UseFilters(F)` on a method or a controller answers only the errors that `@Catch(...)` of `F` names, subclasses included, as filters found globally already did. Before, it answered every error of the route: with `@Catch(PaymentError) class F` on a guarded route, an anonymous caller got `F`'s answer in place of the 401.

  - **Who sees a difference:** an application with `enableExceptionFilters: true` and a filter in `@UseFilters` whose `@Catch(...)` names some types and that also answered others. Those errors now go to the next filter that names them, and then to the framework.
  - **To keep the old answers,** write `@Catch()` with nothing named on that filter: it answers every error, a guard's refusal included. To answer refusals only, name `AppError`.
  - A filter class with no `@Catch()` still answers every error. One that extends a filter and has no `@Catch()` of its own now catches what its parent names.
  - The order stays: the method's filters, the controller's, the global ones. Within one place the closest type now goes first, as among the global ones, and `@Catch()` last.

- 6bea988: `expressots check` and `expressots inspect` read a v5 preview application (`preview: "v5"` in `expressots.config.ts`). They load `src/app.ts`, or the file `--app` names, through a small loader run by `tsx` or Bun, and never run `main.ts`: nothing listens, Studio does not start, and no provider's `bootstrap()` runs. `check` prints one line with the modules, controllers, routes, public routes and providers, or the framework's error with its EXP code; `--json` gives one object. `inspect` prints the routes with what they validate, their guards and interceptors, the providers, modules, event handlers and the authenticator; `inspect --json` prints `describe()` unchanged. v4 projects keep v4's behaviour.

  `createApp()` in `@expressots/core/next` stops with a new code, EXP1009, when two routes answer the same request: the same method and path, parameter names aside. The router kept both and served only the first, so the second's guards never ran.

- 596c9ef: `app.describe({ schemas: jsonSchemaOf })`, with the new `jsonSchemaOf` of `@expressots/core/next`, adds to each route the JSON Schema of its `body`, `params`, `query` and `headers`, from the schema's own Standard JSON Schema support (zod 4.6 has it), as the route accepts them. `"x-incomplete"` marks what JSON Schema cannot say, such as a `refine()`, or a schema that has no JSON Schema. `describe()` without the option is unchanged, and a Worker that does not import `jsonSchemaOf` does not carry it.

  `expressots openapi` in a v5 preview project writes an OpenAPI 3.1 document from that description, without `@expressots/studio`: paths, parameters, bodies, declared statuses, the problem documents of 400, 401 and 403, and which routes are open. It never writes a role name, and stops when a schema holds a secret from the environment. `--fail-on-drift` names each route that changed. `--app` names the file that exports the application; `--src`, `--global-prefix` and `--api-version` are refused there. v4 projects keep v4's behaviour.

### Patch Changes

- 3b6d541: `@expressots/core/next` exports `log` and `ENVIRONMENT` of `@expressots/micro`, marked `@internal`, so a package built on the v5 preview logs in the application's format: one line of JSON for each entry in production. Applications do not need them.
- 29611e3: `enablePreloading`, `enableCaching`, `scopeExtractors` and `defaultGuardPriority` of `setupAuthorization()` and `setupAuthorizationForExpress()` are deprecated: they never had any effect. In development one warning names those the application sets. Which requests are let in does not change.

  Remove them. What does work:

  - `enablePreloading`: load permissions in your AuthProvider's `getUser()`, and answer for them in the principal's `hasPermission()`.
  - `enableCaching`: a result is cached only for a guard whose `@Guard()` says `cacheable: true`.
  - `scopeExtractors`: bind your own `IScopeExtractor` before `setupAuthorizationForExpress()`.
  - `defaultGuardPriority`: set `priority` in the `@Guard()` of each guard.

- 05e9c1e: `describe()` and Studio show the right file for a v5 module or route defined at the top level of a file on Bun, and in every other stack frame without a function name. They showed `    at /app/src/user.module.ts`; it is `src/user.module.ts`. On Windows the file is relative to the project for ES modules too, and has `/` in every case.
- 1638f86: `expressots check --json` has the framework's development warnings under `warnings`, such as `EXP3001` for `@validatedBody()` without a schema, as `{ code, summary, why, fix }`. Before, only the text output showed them. In a v5 project it also names the routes that change data and have no guard. A warning still passes: the exit code does not change.
- 6a0bc8b: The help of `expressots check`, and core's `llms.txt`, say what a passing check covers (modules, routes, dependencies) and what it does not: no provider's `bootstrap()` runs, so a wrong secret or an unreachable database passes. The check itself is unchanged.
- 05e9c1e: The warning of `expressots check` about a v5 controller in no module carries the code `EXP4002`, in the text and as `code` with `--json`. The code's description now covers v5 too: there the application starts, and the controller's routes answer 404.
- 7ffc33b: `expressots upgrade --write` moves a project module by module. The modules that are ready go to `createApp()`; the others stay on v4, and the report says why. `src/app.ts` then exports both halves, and `src/main.ts` serves them on one port with `serve(app, { port, fallback })`, which stops both. Run it again as more become ready: they join the same `createApp()`, and the last run takes the v4 half away. `expressots check` must pass for both halves, or every file goes back.

  What would change an answer blocks: a route of a module on v5 that shares requests with one still on v4, in either direction (`shadowed-route`); a class that v4's authenticator needs too (`shared-class`); a `createApp()` with another prefix than v4's, or without what replaces v4's `helmet` and CORS. `mixed-state` says what a project on both versions has to know.

  A PUT, PATCH or DELETE route with no `@Http()` keeps v4's empty 204: upgrade writes `status: 204` where v4 dropped a value, and the report names those routes. The rule `status-default` is gone.

  Express middleware that looks like authentication, by its name or package, now blocks with a plain warning: the routes that move would be open to anyone, and the fix is an `Authenticator` with `requireAuth()` in `createApp()`. Upgrade no longer writes `public: true` on the routes such a middleware covered. If `--without` accepts the loss, `middleware-dropped` names those routes, also after `--write`.

  In a project on both versions, `expressots check` and `expressots inspect` say that the routes still on v4 are not covered, as `notCovered` with `--json`. `expressots openapi` says it on stderr, when it writes and when `--fail-on-drift` passes or fails; the document and the exit status are as before.

  `llms.txt` of `@expressots/core` describes it.

- 20327e7: `expressots upgrade` reports what stands between a v4 project and the v5 API (`@expressots/core/next`), module by module. A module is ready, or blocked by findings that each name a rule, a place and a fix; most fixes are valid v4. `--without <names>` accepts losing application-wide middleware v5 does not have, `--json` prints one object, and the exit status is 0 (nothing left by hand), 1 (something is blocked) or 2 (it could not run). Without `--write` it changes no file, and it runs none of the project's code to read it. It uses the project's own TypeScript, loaded only when the command runs.

  `llms.txt` of `@expressots/core` names the command.

- 79656ac: `expressots upgrade` shows what each ready module becomes on the v5 API, as a diff per file and as `changes` in `--json`: injection, providers, modules, events and life cycle. The whole project is type-checked in memory with the changes, and a module whose rewrite brings an error is blocked with `type-error`, the v4 line and TypeScript's message.

  `@provide()` becomes `@provideSingleton()` only where no caller can tell. A class that computes a field's first value (`Date.now()`), sets a field through a cast or a pattern, or hands `this` to other code stays one per request, and is now listed under `request-scope`.

  `llms.txt` of `@expressots/core` names `changes`.

- 3026c91: `expressots upgrade` shows what routes, parameters, statuses, guards and interceptors become on the v5 API. v4's route decorators become `@GET`…`@DELETE` with their schemas, status, guards and interceptors as options, and the handler takes one object. `id: number` becomes `z.coerce.number()`. Guard classes that read only the caller and the path, and interceptor classes that hand on what `next.handle()` gives, are rewritten; others stay blocked with a fix. In an application with an authenticator, each route v4 left open gets `public: true`.

  The report also names answers that change: 403 that becomes 401 where a guard runs before `@RequireAuthentication()`, a query value sent twice, and guards and interceptors that throw, catch or change the result.

- e9ad075: `expressots upgrade --write` moves the modules that are ready to the v5 API; the others stay on v4, on the same port. Once all have moved, the application class becomes `createApp()`, `main.ts` starts it with `serve()`, a new `src/env.ts` loads `.env` first, and `package.json`, `tsconfig.json` and `expressots.config.ts` follow. An application with an authenticator denies by default, and each route v4 left open says `public: true`.

  Each run changes all the files it names or none. The result must compile and pass `expressots check`, and every file must be committed in git first; if anything fails or stops it, each file goes back byte for byte. With a module still blocked it exits 1. It never runs `npm install`.

  The report names three more things: `body-parsing` where v4 was not told to read bodies, `error-shape` for the members v4's problem documents had besides RFC 9457's, and v4's authenticator class once nothing uses it. The preset `production` is no longer said to send CORS headers, and `cors()` is left out where the `cors` package is not installed, since v4 sent none there either.

  `llms.txt` of `@expressots/core` names `--write`.

- 7385f55: `llms.txt` says which findings of `expressots upgrade --json` to fix first: those without `waitsFor`.
- 98b7f46: Three fixes to the v5 preview's guards, found by running the preview template against Studio:

  - A guard that comes twice on a route runs once: the same guard class, or the same built-in guard, as when a route repeats the application's `requireAuth()` to type its principal. `describe()` and Studio list it once.
  - An untyped guard beside a typed one no longer erases the principal's type: with `guards: [requireAuth<Account>(), Audit]` the handler's principal stays `Principal<Account>`. Route options are inferred as `const` (TypeScript 5.0 or later), so each guard keeps its own type.
  - `describe()` lists the `EventEmitter` every application has (module `createApp`), so a map's edge to it, which shows who publishes events, points at a node.

- 78aa8fe: Security: CORS credentials are allowed only for origins the application names. The `api` middleware preset no longer allows credentials by itself, `credentials: true` without an `origin` has no effect, and `credentials: true` with an `origin` that accepts every origin refuses to start with `EXP4005`. If a front end on another origin sends cookies to your API, list it: `applyPreset("api", { security: { cors: { origin: ["https://app.example.com"], credentials: true } } })`. An override replaces the preset's whole `security` setting, so include the `headers`, `cors` and `rateLimit` values you want to keep.
- 1bf6e53: Requests to a v5 application under `createTestApp(app)` come from 127.0.0.1, as they would from the same machine to a real server. `clientAddress(request)` and `ctx.clientAddress` were `undefined` there, and `rateLimit()` warned that it could not tell clients apart. It counts all requests of the test application together, with no warning. v4 test applications do not change.
- 7114459: The ESM files are published without comments, except the marks that bundlers and other tools read (`@__PURE__`, licence notices and the like). A v5 Worker that is not minified is 0.35 KiB smaller (gzip); a minified one is the same. The declarations keep their JSDoc, and the CommonJS files are unchanged.
- 3b6d541: The catalogue's entry for EXP4006 is true for all that raises it: also for `maxBodySize` and `cookie()`, and for a value given during a request, which is answered with 500 and does not stop the start.
- 1bf6e53: The catalogue's entry for EXP4006 is true for every function of `@expressots/micro` that refuses an option, not only `cors()` and `secureHeaders()`: `rateLimit()` raises it too, and so do `serve()` and `toNodeHandler()` for `trustProxy`.
- aeac1aa: In the v5 preview, a guard lets a request through only if its `check` gives exactly `true`, or a promise of it. Until now any truthy value did, so a guard that returned an object, such as v4's `GuardResult` or `{ allowed: false }` typed as `any`, let everyone in. Anything but `true` is now the usual refusal, 401 or 403, in a list of guards, in `combineGuards()` and in `anyGuards()`.

  A promise that is not an instance of the global `Promise`, from another realm or library, is now awaited in a list of guards, as `combineGuards()` and `anyGuards()` already did.

- 78aa8fe: Security: a route that declares a guard is never served without it. When a route or controller uses `@UseGuards`, `@RequireRoles`, `@RequirePermissions`, `@RequireAuthentication` or `@RequireOwnership` and authorization is not set up, the application now refuses to start with `EXP4004`, naming the routes and the call to add: `setupAuthorizationForExpress()` in `configureServices()`. A guard's decision is now always taken for the request and the guard it belongs to, and `@RequirePermissions()` with no permission is an error.
- 84e8480: A `NODE_ENV` the process was started with now wins over one in a `.env` file, in `loadEnvSync()` and `bootstrap({ envFileConfig })`. Before, the `NODE_ENV=development` of a copied `.env.example` turned a production start into a development one. A `NODE_ENV` in a file still applies when the process was started without one.
- e2347d2: `createApp()` from `@expressots/core/next` and `micro()` decide the environment by one rule: `environment` when given, else `NODE_ENV`, else production on AWS Lambda and Cloudflare Workers and development elsewhere. `createApp()` took an unset `NODE_ENV` for development on both.

  A v5 application whose `bootstrap()` failed answered 503 with the error's message, which may quote a connection string, on a Lambda function with no `NODE_ENV`. It now sends the message only when `environment` or `NODE_ENV` says `"development"`; the log has the error everywhere.

- 7385f55: `permissionHierarchy` of `setupAuthorization()` and `setupAuthorizationForExpress()` is deprecated: no guard ever read it, so it lets nobody in. In development the application says so once at the start. Which requests are let in does not change.

  Have the principal's `isInRole()` return `true` for the roles a role includes, and its `hasPermission()` for their permissions. The `IPermissionHierarchy` service stays, and still answers code that asks it directly.

- 84e8480: The rate limit middleware uses the named `rateLimit` export of `express-rate-limit`, so starting or testing an application no longer prints `WRN_ERL_DEPRECATED_DEFAULT_EXPORT`.
- cdc1059: `serve()` from `@expressots/micro/node` rejects with `EXP4001` when another process has the port. The message names the port and the fix, a free port through `PORT`, where Node's `EADDRINUSE` stack named neither. Code that compared `error.code` with `"EADDRINUSE"` compares it with `"EXP4001"` now; every other error of the start is unchanged.

  The EXP4001 row in `llms.txt` of `@expressots/core` says that `serve()` never takes the port over.

- 78aa8fe: Two security fixes for v4 applications:

  - **`@FileUpload()`:** the request is answered once the upload and the handler are done. It was answered before, and the second answer ended the server process. An upload multer refuses gets its 400 also where the handler does not take the response, and an error of the handler reaches the error handler.
  - **Guards given as a class**, such as `@UseGuards(AuthenticatedGuard)`: an answer is remembered for the request itself, no longer for its id. A caller who repeated the id of another request could get in where the application takes the id from a header. Nothing is kept once the request is gone; memory grew with every request a guard let in.

- 654c544: In development the application now says at the start when `@validatedBody()`, `@validatedQuery()`, `@validatedParam()` or `@validatedHeaders()` names no schema and nothing else says what to check. The warning (`EXP3001`) comes once per handler, with the reason and the fix, such as `@validatedBody(CreateUserDto)`. Which requests are accepted does not change, and production does no extra work.

  The description of `EXP3001` covers this case too.

- Updated dependencies [3b6d541]
- Updated dependencies [0c2f48e]
- Updated dependencies [3b6d541]
- Updated dependencies [e2347d2]
- Updated dependencies [7114459]
- Updated dependencies [6a75a33]
- Updated dependencies [5c4e39b]
- Updated dependencies [c52f152]
- Updated dependencies [72db5e7]
- Updated dependencies [01dc34e]
- Updated dependencies [85f4feb]
- Updated dependencies [5381579]
- Updated dependencies [e2347d2]
- Updated dependencies
- Updated dependencies [42a62de]
- Updated dependencies [cdc1059]
- Updated dependencies [e2347d2]
- Updated dependencies [a980a73]
- Updated dependencies [07fa794]
- Updated dependencies [e2347d2]
- Updated dependencies [5eb013c]
- Updated dependencies [b7d3d07]
  - @expressots/micro@4.6.0
  - @expressots/shared@4.6.0

## 4.5.2

### Patch Changes

- ExpressoTS 4.5.2 fixes two things: console.error(err) in an application class prints the error and its stack again instead of {} (most visible in production with Express 5.3.0), and a validation error now names a key the schema doesn't allow in its field.
- b799a29: A validation error for a key the schema does not allow names that key in `field`. With a zod `strictObject`, a body carrying `role` was answered with `{ "field": "", "message": "Unrecognized key: \"role\"" }`, so a client could not tell which key to remove. Each unknown key is now its own error, `{ "field": "role", "message": "Unrecognized key: \"role\"", "code": "unrecognized_keys" }`, and a nested one carries its full path, such as `profile.admin`. Other validation errors are unchanged.
- Updated dependencies
  - @expressots/shared@4.5.2

## 4.5.1

### Patch Changes

- `@expressots/micro` on AWS Lambda without `NODE_ENV` now answers errors as production, with no error messages or nearby routes leaked, matching core; and `cloudflareBindings<Env>()` in adapter-express accepts optional bindings under `strictNullChecks`.
- Updated dependencies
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

- Updated dependencies
  - @expressots/shared@4.5.0

## 4.4.1

### Patch Changes

- Introspection and Route performance adjustments
- Updated dependencies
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

- ab2f1e8: Dependency-injection errors now say who asked and what to change.

  - An unbound dependency (`No matching bindings found for serviceIdentifier: X`)
    now names the class and constructor argument or property that asked for it,
    shows the dependency chain when it is more than one step, and says how to
    fix it. Code `EXP1001`.
  - A constructor parameter the container cannot type
    (`Missing required @inject or @multiInject annotation`) now explains why it
    happens, including the case where the code works when compiled with `tsc`
    and fails under `tsx`, and says what to add. Code `EXP1002`.

  The first line of each message is unchanged. Both errors are now instances of
  the new `FrameworkError` class, which carries the code as `error.code`.

  New exports: `FrameworkError`, `formatFrameworkError`, `frameworkErrorCodes`
  and their types.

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

- faa616a: `EXPRESSOTS_LOG=json` makes the framework write one JSON object per line in any environment.

  Until now JSON output was tied to production, and getting it in development
  meant editing the logger's configuration. The variable is set by whoever runs
  the process, a CI job or a coding agent included, and nothing in the project
  changes. It wins over the logger's configuration, `ConsoleTransport.forDevelopment()`
  included.

  With it:

  - log lines are the same JSON the logger writes in production, with no colour
    codes;
  - the startup banner is one line, `ExpressoTS v4.4.0 started on port 3000`,
    with the banner's facts (environment, port, counts of controllers, providers
    and routes, startup time, memory) as fields;
  - a line about a framework error or a development warning carries its code as
    a field of its own, e.g. `"code":"EXP2001"`. Production JSON lines gain the
    same field.

  Also fixed: the startup banner wrote colour codes even when its output was not
  a terminal, in production too, where they ended up in collected logs. It now
  follows the rule the logger follows: no colour under `NO_COLOR`, in production,
  or when output is piped; colour at a terminal or under `FORCE_COLOR`.

  Not covered: an error that no handler catches is still printed by Express as a
  plain stack trace.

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

- 4276516: A request is refused when its validation rules cannot be applied.

  With `this.Middleware.addValidation()` on and class-validator or
  class-transformer missing, a body typed with a class-validator class was
  accepted unchecked. Outside production a warning (`EXP3002`) said so; in
  production nothing did. The usual way to get there is to install
  class-validator and forget class-transformer, which it does not depend on.

  A request for a class that **declares rules** is now answered with 500 in every
  environment, and the log names the class, the missing package and the fix:

  ```text
  CreateUserDto declares validation rules, but class-transformer could not be loaded, so the rules cannot be applied.
    Why: accepting the value unchecked would let through what the rules forbid, so the request is refused.
    Fix: install class-validator and class-transformer in the application.
    Code: EXP3002
  ```

  - A class that declares no rules has nothing to apply. Its requests are served
    as before, with the development warning.
  - An application that has both packages installed is not affected.
  - The failure is a server error, not a validation error: the client is not told
    about the application's setup.

  **If you upgrade and a route starts answering 500 with `EXP3002` in the log,**
  install both packages: `npm install class-validator class-transformer`. Until
  now that route accepted every body.

### Patch Changes

- 59877ed: `llms.txt` now carries the error-code table, the three most common mistakes with their fixes, and the `check` and `inspect` commands.

  The file ships with `@expressots/core` and is what `expressots llms` prints, so
  a coding tool with no access to the documentation can still look up what
  `EXP1002` means and what to change. The `AGENTS.md` of the application
  templates carries the same table and commands.

  A test keeps the tables complete: a code added to the framework's catalogue
  without an entry in `llms.txt` fails the build.

- 8104c75: Documentation links lead to pages that exist.

  Links in error messages, templates and READMEs pointed at
  `https://expresso-ts.com/docs/…`, which answers 404 for every path. The
  documentation is served from `https://doc.expresso-ts.com/docs/…`. Each link
  now uses that host, and five that named a page which exists on neither were
  repointed to the page that covers the subject (the `.env` and CI messages from
  `bootstrap()` now lead to the environment section of the bootstrap page, for
  example). Every resulting address was requested and answered 200.

- 96e9c91: Applications built with `micro()` can answer errors as problem documents and validate a request body.

  - `app.setErrorHandler({ problemJson: true })` answers every failure as an RFC 9457 problem document (`application/problem+json`), in every environment: an error a route throws, and a request for a route that does not exist. An `AppError` keeps its status and message. Any other error is answered with 500 and logged, and its message is sent outside production only. Passing a function still installs a handler of your own.
  - `validateBody(schema)` is middleware for a route written as a function, where there is no parameter to put `@validatedBody` on: `app.post("/users", validateBody(CreateUser), (req) => ...)`. The schema is a zod schema, a yup schema or a class-validator class. A body that does not pass is answered with 400 and the list of fields that failed, and the handler does not run.
  - With no error handler set, a micro application now answers an uncaught error with a problem document outside production, as an application class does since this release. In production it answers as before.
  - The 404 response of a micro application carries the code `EXP2003`.

  The `micro` template uses both: it calls `setErrorHandler({ problemJson: true })`, ships one validated route, and its test runs against the application the template exports.

- 512eb61: `expect(response).toBeJSON()` passes for `application/problem+json`.

  The matcher required the content type to contain `application/json`, so an
  error response sent as a problem document failed it although its body is JSON.
  It now accepts `application/json` and any media type with the `+json` suffix.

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

- Updated dependencies
  - @expressots/shared@4.4.0

## 4.3.1

### Patch Changes

- Studio accepts local connections only and no longer records credentials.
- Updated dependencies
  - @expressots/shared@4.3.1

## 4.3.0

### Minor Changes

- f7592b3: Help AI coding tools land on the v4 API.

  - `AppFactory` is exported again as a compile-time tombstone: any call to
    `AppFactory.create()` fails to compile with a message that names the
    replacement, `await bootstrap(App)`, and throws the same message at runtime.
    It is marked `@deprecated` and will be removed in v5.
  - `llms.txt` now actually ships in the package. It was listed in `files` but
    lived outside the package directory, so 4.2.1 published without it.

- Release v4.3.0

### Patch Changes

- 834c930: FileTransport no longer loses log lines when two size-based rotations happen
  within the same millisecond. Rotated filenames now receive a sequence suffix
  when the timestamped name (or its `.gz` form) already exists, instead of
  renaming over the earlier rotated file.
- Updated dependencies
  - @expressots/shared@4.3.0

## 4.2.1

### Patch Changes

- Release v4.2.1
- Updated dependencies
  - @expressots/shared@4.2.1

## 4.2.0

### Minor Changes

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

- Updated dependencies
  - @expressots/shared@4.2.0

## 4.1.1

### Patch Changes

- Readme tags update
- Updated dependencies
  - @expressots/shared@4.1.1

## 4.1.0

### Minor Changes

- Project monorepo & small fixes

### Patch Changes

- Updated dependencies
  - @expressots/shared@4.1.0

## [4.0.0](https://github.com/expressots/expressots/compare/4.0.0-preview.3.4...v4.0.0) (2026-07-16)

Stable release. Closes the v4 preview line with a production hardening pass.

### Breaking Changes

- **removed deprecated APIs:** `AppFactory` is no longer exported (it remains the internal engine behind `bootstrap()`); the v3 `InMemoryDataProvider`/`InMemoryDataTable` were removed (use `InMemoryDBProvider`); the `LazyServiceIdentifer` typo alias was removed (use `LazyServiceIdentifier`); `Logger#formatMessage` (legacy) and `AppContainer#viewContainerBindings` (use `getFormattedBindingsView()` or `introspect()`) were removed.
- **engines:** minimum Node.js is now 20.19.0 (aligned across all @expressots packages).

### Features

- **subpath exports:** `@expressots/core/testing`, `@expressots/core/di`, `@expressots/core/render`, and `@expressots/core/path-resolver` are now importable directly for a leaner dependency surface. The root export keeps the full surface for compatibility.
- **validation:** new `validationRegistry` shared singleton export, matching the adapter documentation (`validationRegistry.register(createZodValidator())`).
- **optional validator peers:** `zod`, `yup`, and `class-validator` are now declared as optional `peerDependencies`, so package managers surface version compatibility without forcing an install.
- **llms.txt:** the published package now ships an `llms.txt` summary of the public API for AI coding agents.

### Build System

- TypeScript 7 compatibility: build configs no longer use the removed `downlevelIteration` and `moduleResolution: "node"` options (now `node16` with explicit `rootDir`); the codebase type-checks cleanly under TypeScript 7. The toolchain itself remains TypeScript 5.x.
- published manifest is now stripped of `devDependencies`, `scripts`, and repo-only tooling config by `release:prepare`.
- type declarations now ship once (`lib/cjs/types`) and serve both the CJS and ESM entry points; the previously duplicated `lib/esm/types` tree is gone, cutting the installed size by about 1.5 MB.
- `sideEffects` is now declared so bundlers can tree-shake safely without dropping decorator registration modules.
- correction to earlier notes: subpath `exports` first ship in this release; preview.3 only exposed the root entry point.

## [4.0.0-preview.3.4](https://github.com/expressots/expressots/compare/4.0.0-preview.3.3...4.0.0-preview.3.4) (2026-06-13)

### Bug Fixes

- **deps:** replace local `file:` tarball references with registry semver ranges so published packages install cleanly ([5ed7f75](https://github.com/expressots/expressots/commit/5ed7f75))

### Documentation

- clarify bootstrap and path resolver comments ([55e850f](https://github.com/expressots/expressots/commit/55e850f))

## [4.0.0-preview.3.3](https://github.com/expressots/expressots/compare/4.0.0-preview.3.2...4.0.0-preview.3.3) (2026-06-10)

### Features

- **validation:** add `extractSchema()` to the Zod adapter and a `schemaToJsonSchema` helper ([2f1dc73](https://github.com/expressots/expressots/commit/2f1dc73))

## [4.0.0-preview.3.2](https://github.com/expressots/expressots/compare/4.0.0-preview.3.1...4.0.0-preview.3.2) (2026-06-06)

Maintenance release aligning the v4 preview bundle versions across packages. No core source changes.

## [4.0.0-preview.3.1](https://github.com/expressots/expressots/compare/4.0.0-preview.3...4.0.0-preview.3.1) (2026-06-06)

### Features

- **db-in-memory:** many-to-many relation support and validation in the in-memory adapter ([1fb20f1](https://github.com/expressots/expressots/commit/1fb20f1))
- **logger:** structured log output with timestamp formatting and ANSI color detection in the console transport ([bbfb4f8](https://github.com/expressots/expressots/commit/bbfb4f8), [e4c7adc](https://github.com/expressots/expressots/commit/e4c7adc))
- **env:** richer `loadEnvSync` options and documentation ([7ae8300](https://github.com/expressots/expressots/commit/7ae8300))

### Security

- upgrade release tooling (release-it 17 to 20, @release-it/conventional-changelog 8 to 11) to clear audit findings ([7775a14](https://github.com/expressots/expressots/commit/7775a14))

## [4.0.0-preview.3](https://github.com/expressots/expressots/compare/3.0.0...4.0.0-preview.3) (2026-05-25)

Part of the ExpressoTS **v4.0.0 preview bundle**. See the [v4.0.0 release notes](https://expresso-ts.com/docs/4.0.0/prologue/release) and the [upgrade guide](https://expresso-ts.com/docs/4.0.0/prologue/upgrade_guide) for the full picture.

> The Express-specific surface (`@Accept`/`@Consumes`/`@Produces`, `StreamResponse`, the fluent `micro()` API, `setupInterceptorsForExpress`/`setupEventSystemForExpress`/`setupLazyLoadingForExpress`, `@Version` and the `Patterns` route-constraint catalogue) lives in **`@expressots/adapter-express`**. See its CHANGELOG for that surface.

### Features (core)

- **interceptors:** new AOP system (`@Interceptor`, `IInterceptor`, `ExecutionContext`, `CallHandler`) with composition helpers `whenInterceptor`, `unlessInterceptor`, `pipeInterceptors`, `combineInterceptors`, and built-ins `LoggingInterceptor`, `PerformanceInterceptor`, `TimeoutInterceptor`.
- **events:** type-safe event bus (`EventEmitter`, `@OnEvent`, `@OnEvents`, `@When`, `IEventHandler`) with auto-discovery, priority-based execution, `EventRecorder`, and `EventFlowTracker`.
- **lazy loading:** `LazyModule` with `withPreloadHint`, `withLazyConfig`, `CreateLazyModule`, plus standalone helper exports of the same names; `idle` / `immediate` / `manual` warmup strategies and zero-config route detection from `@controller()`.
- **configuration:** type-safe `defineConfig` + `Env.{string,number,boolean,enum,port,url,secret,array,json}` field builders with inline multi-environment defaults, `SecretValue` auto-redaction, helpful validation errors, and `Env.when()` helper for environment-specific resolution.
- **logging:** 11-phase production logger with `Logger.configure` (static + instance), `withContext`, `child`, transports (`ConsoleTransport`, `FileTransport`, `HttpTransport`), redaction, suggestions, flow tracker, performance metrics, grouping, query/export API, and health monitor.
- **authorization:** guard system with `@RequireAuthentication`, `@RequireRoles`, `@RequirePermissions`, built-in `AuthenticatedGuard` / `RoleGuard` / `PermissionGuard` / `ResourceOwnerGuard`, ABAC via `@RequirePolicy`, composition helpers `combineGuards` / `sequenceGuards` / `whenGuard`, permission hierarchy, multi-tenant support, request-scoped caching.
- **middleware:** named registry (`getMiddlewareRegistry`, `use`, `compose`, `when`, `parallel`, `timeout`), category-based preset API via `applyPreset()` / `definePreset()` (available both as `Middleware` instance methods and as standalone exports) with eight built-in presets (`api`, `web`, `spa`, `microservice`, `graphql`, `minimal`, `development`, `production`), `MiddlewareProfiler`, optional-package resolver.
- **smart validation:** auto-detected `class-validator` integration with helpful errors, plus built-in adapters for **Zod** (`createZodValidator`) and **Yup** (`createYupValidator`) with optional peer dependencies — install only the validator you actually use.
- **error handling:** RFC 7807 compliant `AppError` with helpers (`badRequest`, `notFound`, `validationFailed`, etc.), auto-discovered exception filters via `@Catch`, route-level `@UseFilters`, and inherited filter matching.
- **lifecycle hooks:** `IBootstrap`, `IShutdown`, `@postConstruct`, `@preDestroy` on DI-managed classes.
- **DI scopes:** `Scope.Singleton` / `Transient` / `Request` plus custom scopes (`tenant`, `transaction`, `workflow`, `session`) via `provideInScope`.
- **testing module:** `createTestApp`, `request` fluent API, `mockProvider`, `setupExpressoTSMatchers`, `expectStatus`, `expectBody` (with partial matching), snapshot testing, load testing, database fixtures.

### Breaking Changes

- `.env` files are **opt-in** — `bootstrap()` now requires `envFileConfig` to load `.env`. Containerised deployments no longer trip "missing .env" alarms. See ADR-001.
- `AppFactory.create()` is deprecated in favor of `bootstrap()` from `@expressots/core` (still exported for advanced use; will be removed in a future major).
- Node.js 20.18.0+ is now the minimum supported runtime (now declared in `engines`).

### Build System

- `@expressots/shared` is now a runtime `dependency` (previously misclassified as `devDependency`), so a fresh install of `@expressots/core` no longer crashes with `Cannot find module '@expressots/shared'`.
- dual ESM + CJS publication via conditional `exports` (root entry point; subpath exports arrive in 4.0.0 stable).
- migrated from Vitest to Jest 29.
- embedded our customised DI implementation (replaces `inversify`).
- embedded `reflect-metadata` so consumers don't have to install it explicitly.

## [3.0.0](https://github.com/expressots/expressots/compare/3.0.0-beta.3...3.0.0) (2024-12-04)

### Tests

- update MockWebServer to use Server and IWebServerPublic types ([3c736c3](https://github.com/expressots/expressots/commit/3c736c34d3746c765567b996f65b6534eebc83f2))
- update unit tests for AppFactory.create() to include close() ([24446d8](https://github.com/expressots/expressots/commit/24446d857c4507011bd35b8024bc3d4bedc1229c))
- update unit tests for AppFactory.create() to include close() ([24446d8](https://github.com/expressots/expressots/commit/24446d857c4507011bd35b8024bc3d4bedc1229c))

## [3.0.0-beta.3](https://github.com/expressots/expressots/compare/3.0.0-beta.1...3.0.0) (2024-11-28)

### Features

- implement in-memory data provider and repository interfaces ([09561fa](https://github.com/expressots/expressots/commit/09561fa1385e040bc235ba0d699f654f269c0a21))

### Tests

- add unit tests for insert, update, delete, and find methods in InMemoryDataTable ([a96f4a6](https://github.com/expressots/expressots/commit/a96f4a6076ca7aebbac853317006f67de5daf9d2))

## [3.0.0-beta.1](https://github.com/expressots/expressots/compare/2.16.2...2.17.0) (2024-11-17)

### Features

- add di impl and remove inversify deps ([9ff6302](https://github.com/expressots/expressots/commit/9ff630214aa655ddd51af511175c2b2d5429a3ef))
- add env configuration load from expressots.config ([fc61d44](https://github.com/expressots/expressots/commit/fc61d44457a7899c576f8ef9bf4a21c65008280a))
- remove binding decor deps & offer as core ([a8aeecc](https://github.com/expressots/expressots/commit/a8aeecc8876b954fbb3cad1918e41e2e0b29febf))

### Bug Fixes

- adjust env validator to load files dynamically ([09d0cc3](https://github.com/expressots/expressots/commit/09d0cc3f9da354dcd3a5c50e8f3d8fbab192cb94))
- adjust env validator to load files dynamically ([d1c5a2e](https://github.com/expressots/expressots/commit/d1c5a2ebdd4b192f5e450a0f08fb84d219dbb32e))
- update license reference ([acb5f7e](https://github.com/expressots/expressots/commit/acb5f7e95ef61796841f1cd999cc185fe2c9b662))
- view binding tables info ([f93abb6](https://github.com/expressots/expressots/commit/f93abb64b869af33299977163d5e36387bf57d7b))

### Code Refactoring

- change express types deps ([c10336b](https://github.com/expressots/expressots/commit/c10336b896076f06e98152ce23d0d5850b5a4c97))
- clean up code by removing unnecessary whitespace and improving formatting ([2090efd](https://github.com/expressots/expressots/commit/2090efd73dea7e9de938072d527e076ae28aeb92))
- enhance doc by adding [@public](https://github.com/public) API annotations and cleaning up comments ([f98a52c](https://github.com/expressots/expressots/commit/f98a52c4fa5b620d275fc561c9a7af6a13b0088b))
- make basecontroller injectable ([d2ef5a7](https://github.com/expressots/expressots/commit/d2ef5a77b8d359ba576862f048cae52ab87fe4fc))
- move config to shared lib ([d14bb98](https://github.com/expressots/expressots/commit/d14bb9876b8290a903eb97ae03b77f43a9f750cd))
- remove provide decorators for items not in container ([fb0ecd3](https://github.com/expressots/expressots/commit/fb0ecd3e2ee03346b9aed4d3b2c0f2a0fbde58c4))
- remove unnecessary whitespace in inject.ts documentation example ([538039b](https://github.com/expressots/expressots/commit/538039bb3bfce30b784cbb8c7617a8ad4c165af7))
- remove unnecessary whitespace in URL Encoded Parser documentation ([d81610d](https://github.com/expressots/expressots/commit/d81610d1f679993abd6a899246701d41d6ae2e53))
- remove unused Compiler and ExpressoConfig imports from AppFactory ([913d919](https://github.com/expressots/expressots/commit/913d9190e24ef1bb332227291032591037fef87a))
- remove vitest configuration and update types in tsconfig ([047f7a2](https://github.com/expressots/expressots/commit/047f7a2ff4487b5a512dd428510a7506607b2d9a))
- reorg files application, console, color and logger ([2bb619e](https://github.com/expressots/expressots/commit/2bb619e62d6a1f9501c39588d16bb86e4773dd4a))
- simplify application container and factory, enhance provider interface ([2f32b1d](https://github.com/expressots/expressots/commit/2f32b1dfcc2a6ed2458cf88e7530024ebaba05af))
- update @expressots/shared dependency to version 0.2.0 ([61b5c27](https://github.com/expressots/expressots/commit/61b5c277d1d9408a76c232248d2d3edaa468a8f4))
- update app factory and container tests, improve mocks and error handling ([9852507](https://github.com/expressots/expressots/commit/98525075ac644f6ae1703fd8c53097e195815a00))
- update container and interface ([4be3fd5](https://github.com/expressots/expressots/commit/4be3fd5b2a949d4995dc95984be87c53cf844992))
- update ContainerOptions interface and improve AppContainer logging ([b31de0d](https://github.com/expressots/expressots/commit/b31de0d3603d05d0152479db18c9ae4abee278a8))
- update decorators to export and enhance doc with [@public](https://github.com/public) API annotations ([a935933](https://github.com/expressots/expressots/commit/a9359338c82c11fc6c1e1c6881a271de0e4bc80a))
- update express imports and usage in middleware-service ([f8046bd](https://github.com/expressots/expressots/commit/f8046bde624ddbb5dc152a511e79913d509a5384))
- update Jest configuration and improve mock handling for express ([47ae688](https://github.com/expressots/expressots/commit/47ae688030c25dfd3c8510dbefcc7623c49c38a2))
- update package dependencies and migrate interfaces to @expressots/shared ([4cf1582](https://github.com/expressots/expressots/commit/4cf15824ee2fc801fa177a7b1ee37eab0e0bd940))

### Tests

- add unit tests for middleware, provider and repository methods ([2de4d6e](https://github.com/expressots/expressots/commit/2de4d6eafef8dad278fa4281f0789aabbc9c2a59))
- adding early ai agent tests p1 ([7e74f01](https://github.com/expressots/expressots/commit/7e74f01e60e34a65f93ef358dabd83ec5e4a75d9))
- adding early ai agent tests p2 ([0ef25d2](https://github.com/expressots/expressots/commit/0ef25d25c3a22944bbe37272886cc2d65bb74ad0))
- improve unit tests formatting and edge case handling ([8439e5d](https://github.com/expressots/expressots/commit/8439e5dd650ba6c3d7ca092a17052fed3034a6fe))

## [2.16.2](https://github.com/expressots/expressots/compare/2.16.1...2.16.2) (2024-09-02)

### Code Refactoring

- add stackTrace app provider and add @expressots/cli to devDependencies ([212c681](https://github.com/expressots/expressots/commit/212c681eb32e4319545254f62d079da4b457a89a))
- add test and coverage for base controller and error middleware ([5ddb7b2](https://github.com/expressots/expressots/commit/5ddb7b2265d8a7bcd3298133d5f7bb6c14e6d7ef))
- adjust error middleware code property ([ef4e9b8](https://github.com/expressots/expressots/commit/ef4e9b8c2b93e5e3431172f60a28c433858557ae))
- remove render from base controller, add usecase as type T ([9002129](https://github.com/expressots/expressots/commit/9002129f5f1eddd9da7c3b1f641e225d3776159a))
- update templates main.ts removing reflect and serverenv type ([e5a789c](https://github.com/expressots/expressots/commit/e5a789c2a158eef1c0de658f00bb833e1eb8f644))
- update templates nonop & add .env gitignore ([304cf88](https://github.com/expressots/expressots/commit/304cf885e9e9da7dbc7c24184868b1a557d93d04))

## [2.16.1](https://github.com/expressots/expressots/compare/2.16.0...2.16.1) (2024-08-21)

### Bug Fixes

- remove reflect-metadata from main, add server env types ([43a5a33](https://github.com/expressots/expressots/commit/43a5a33d64381456930800555aef3ba0c6d1fd29))

## [2.16.0](https://github.com/expressots/expressots/compare/2.15.0...2.16.0) (2024-08-08)

### Features

- add stack trace option on defaultErrorHandler middleware ([c9005ed](https://github.com/expressots/expressots/commit/c9005ed4e28bd76f7622f1bd006d90b18e8b0cf6))
- add urlEncodedParser default middleware ([ec44767](https://github.com/expressots/expressots/commit/ec44767e41d8a1a208bb2be1120bb13a97942b20))
- bump release-it from 17.5.0 to 17.6.0 ([bbdc3c8](https://github.com/expressots/expressots/commit/bbdc3c8ad692775f96f26ba3da952f38441aa58e))

### Bug Fixes

- remove express dependency and middlewares.spec ([b538cce](https://github.com/expressots/expressots/commit/b538cce0a9b61e43988d3190973dd79993da833b))

### Code Refactoring

- adjust command dev, build, prod ([c819625](https://github.com/expressots/expressots/commit/c819625327a3e9632d418eed0e26af7fa80dcdcc))
- remove opinionated template example ([bca45ac](https://github.com/expressots/expressots/commit/bca45ac19e4415452e6194468d54a6f34ec5c5d7))

### Tests

- ignore middleware service, utils ([6c3e6f7](https://github.com/expressots/expressots/commit/6c3e6f7af7c656ec15e5a5ced23af05eef8a0872))
- ignore spec on coverage & better comments in app-factory ([698053d](https://github.com/expressots/expressots/commit/698053deeb538fdfdff6ed4a75fd616052df4f58))

## [2.15.0](https://github.com/expressots/expressots/compare/2.14.1...2.15.0) (2024-07-17)

### Features

- bump @types/node from 20.14.9 to 20.14.10 ([2061291](https://github.com/expressots/expressots/commit/20612919e11dcaaebe06cf740e7513efc80acdf9))
- bump @typescript-eslint/eslint-plugin from 7.15.0 to 7.16.0 ([4c33e38](https://github.com/expressots/expressots/commit/4c33e38d1d3c7041c72758d1b9001b7e0788927a))
- bump @typescript-eslint/parser from 7.15.0 to 7.16.0 ([db38183](https://github.com/expressots/expressots/commit/db381837868cb0701b332ac5f23437c3bd5ba180))
- bump prettier from 3.3.2 to 3.3.3 ([1d3ee41](https://github.com/expressots/expressots/commit/1d3ee41902344a5fde5e79a0f6fafdde52ea31cd))
- bump release-it from 17.4.1 to 17.5.0 ([a4aa310](https://github.com/expressots/expressots/commit/a4aa3103f0b9df81dfa78f4de34ea3fbc7e407c9))
- bump vitest and @vitest/coverage-v8 ([f186dc3](https://github.com/expressots/expressots/commit/f186dc30c271267f0995276216a616f7b99e21ef))

### Bug Fixes

- remove git modules cmds ([be88854](https://github.com/expressots/expressots/commit/be888548ed225feb43ad6db6929bf8d820ff8e1b))
- update index ([ebb6e8e](https://github.com/expressots/expressots/commit/ebb6e8ece46e343203136e8fc502a95ce23c2440))

### Code Refactoring

- remove render from core ([70ba135](https://github.com/expressots/expressots/commit/70ba135593466cccb5d895029c588e544434dd26))

## [2.14.1](https://github.com/expressots/expressots/compare/2.14.0...2.14.1) (2024-07-04)

### Code Refactoring

- add tests for in memory db ([6914f15](https://github.com/expressots/expressots/commit/6914f156b1fae0b09ba2926e964dc7376a47b67f))
- in memory db internal provider ([168547b](https://github.com/expressots/expressots/commit/168547b79d1b1e72b9ffdc06ec1bd5f7bebae150))
- remove inversify binding dependency ([593620c](https://github.com/expressots/expressots/commit/593620c10c3bce3c4177e92ba75a74bb45a0c789))

### Tests

- increase code coverage ([ae71339](https://github.com/expressots/expressots/commit/ae713397c8f85a49b746cfb2a26c8b83a0e2727f))

## [2.14.0](https://github.com/expressots/expressots/compare/2.13.0...2.14.0) (2024-07-04)

### Features

- bump @types/node from 20.12.7 to 20.14.9 ([ca36368](https://github.com/expressots/expressots/commit/ca3636841c54ff43968e40f8005b35a262920d50))
- bump @typescript-eslint/eslint-plugin from 7.6.0 to 7.15.0 ([3255f6a](https://github.com/expressots/expressots/commit/3255f6ae16279afa35f49585c8f223f2e88c4de9))
- bump @typescript-eslint/parser from 7.6.0 to 7.15.0 ([3ac1c8c](https://github.com/expressots/expressots/commit/3ac1c8c478eb2695062ff590ef0773d276eeebaf))
- bump prettier from 3.3.1 to 3.3.2 ([56c3299](https://github.com/expressots/expressots/commit/56c329900954002d58feb0572ae6dd8f3c12b0ab))
- bump release-it and @release-it/conventional-changelog ([c68612f](https://github.com/expressots/expressots/commit/c68612fffbe1afe5586127a74a85607de7a63cb0))
- bump typescript from 5.2.2 to 5.5.3 ([ee338de](https://github.com/expressots/expressots/commit/ee338de2e7c8da77f5bd39afc42a438be708744a))
- bump vite from 5.2.8 to 5.3.3 ([0299602](https://github.com/expressots/expressots/commit/02996021fec87041dfbeee187a8f77bf3aadcd13))

### Bug Fixes

- engine bump & husky init script ([57d0549](https://github.com/expressots/expressots/commit/57d0549e4e93dd18b94bb182c29ad487963d0131))

### Code Refactoring

- [@provide](https://github.com/provide) is available through core ([6c315e4](https://github.com/expressots/expressots/commit/6c315e4ca68eb079f09d6e4a5b0f689f9bbf810c))
- add test to validate the decorator [@provide](https://github.com/provide) ([e4981c4](https://github.com/expressots/expressots/commit/e4981c44e63197cf812f4d4f3fb010bc7f0c2e4a))

## [2.13.0](https://github.com/expressots/expressots/compare/2.12.0...2.13.0) (2024-06-11)

### Features

- bump prettier from 3.3.0 to 3.3.1 ([90ff872](https://github.com/expressots/expressots/commit/90ff8725e2bba2e72d76d1b9288510dd5434bd0b))

### Code Refactoring

- update adapter-express to latest ([3905e9a](https://github.com/expressots/expressots/commit/3905e9a60ddc5b12df13a0b61e9e82e0ee74df9b))

## [2.12.0](https://github.com/expressots/expressots/compare/2.11.0...2.12.0) (2024-06-07)

### Features

- add code coverage report ([b4d4982](https://github.com/expressots/expressots/commit/b4d4982cf4cd8a0af647c5c20c5ce9aa1818d754))
- add codecov plugin bundler ([9cef3c2](https://github.com/expressots/expressots/commit/9cef3c2cf6624d24eb82b70e87dd0a2ba4ed50f6))
- add codecov plugin bundler ([1edd11f](https://github.com/expressots/expressots/commit/1edd11ff618aaeb0c51d286941c0792038fab982))
- bump @expressots/adapter-express from 1.2.1 to 1.2.2 ([6492983](https://github.com/expressots/expressots/commit/6492983a14a37589937a0586975b92969c7cbfa6))
- bump @types/node from 20.12.3 to 20.12.5 ([74924bf](https://github.com/expressots/expressots/commit/74924bf07cb5b7033c8faa70afa2462c6b37a527))
- bump @types/node from 20.12.5 to 20.12.7 ([a040456](https://github.com/expressots/expressots/commit/a04045644b140044f75ffa950adc8f132648da00))
- bump @typescript-eslint/eslint-plugin from 7.5.0 to 7.6.0 ([05e60bc](https://github.com/expressots/expressots/commit/05e60bc05e8b183b0a219df185a8fbb371e78e4e))
- bump @typescript-eslint/parser from 6.6.0 to 7.5.0 ([d2ade4b](https://github.com/expressots/expressots/commit/d2ade4b11bf3eebf996d34a8df7bf4ef96a33fcf))
- bump @typescript-eslint/parser from 7.5.0 to 7.6.0 ([6e06f7c](https://github.com/expressots/expressots/commit/6e06f7c71dc332908ac309a1ddb009b5d21c4d13))
- bump prettier from 3.2.5 to 3.3.0 ([8f68fa4](https://github.com/expressots/expressots/commit/8f68fa442cc58c92ada69577d3956e7681f701f2))
- update adapter express ver ([afcfd42](https://github.com/expressots/expressots/commit/afcfd4242e7c26291c84cacbde56902901a526bc))

### Bug Fixes

- update codecov actions ([e1637e1](https://github.com/expressots/expressots/commit/e1637e19aabdd93960f29d3c1bd11ca7504443ee))
- update codecov actions ([4c2330f](https://github.com/expressots/expressots/commit/4c2330f01426332b01233c1ecd91e9e68b353ba1))
- upgrade dotenv from 16.0.3 to 16.4.5 ([29fb00f](https://github.com/expressots/expressots/commit/29fb00f3de2ce398634662244ef454efebceb20a))
- upgrade dotenv from 16.0.3 to 16.4.5 ([de7f53e](https://github.com/expressots/expressots/commit/de7f53e4d442296bd8e6da5bf41a2acbb0f421f1))
- upgrade dotenv from 16.0.3 to 16.4.5 ([e325d6c](https://github.com/expressots/expressots/commit/e325d6cdfa834b8cde67dd993e9f1c7b9cd19e84))
- upgrade inversify from 6.0.1 to 6.0.2 ([0975b5c](https://github.com/expressots/expressots/commit/0975b5c02079575104e0c2b151c4ec0e85dcbd0e))
- upgrade reflect-metadata from 0.2.1 to 0.2.2 ([ff93c46](https://github.com/expressots/expressots/commit/ff93c4698630bd0c202012188e13fcd1b06c0c15))

### Documentation

- add codecov badge ([3964037](https://github.com/expressots/expressots/commit/39640373ed98db226b4d7ec4b6dce0fe48d6b53c))
- add npm and build badge ([79a0b87](https://github.com/expressots/expressots/commit/79a0b87b0c09007221cf618e664a4ae9fedea67d))

### Code Refactoring

- container module scope binding for unit test and remove vitest config from tsconfig base ([a93bd31](https://github.com/expressots/expressots/commit/a93bd3115ad855281f9783915d93c74d689c3fae))
- remove vitest/eslint conflict, review pr template ([5e63d64](https://github.com/expressots/expressots/commit/5e63d6475034ca62db4991a77bc5fb0581b1b0e0))
- update adapter version to 1.4 ([ab53902](https://github.com/expressots/expressots/commit/ab53902edbc94d79b69a814d90d26030702c7465))
- update dependencies and jest config ([807c03e](https://github.com/expressots/expressots/commit/807c03e3dbf3441d3535392ecabd5246e462059a))

### Tests

- add unit test application, common, console ([78c1989](https://github.com/expressots/expressots/commit/78c19895c1ed441fb5eee255fd28f1639fa89989))
- add unit test container, controller. decorator ([20591ea](https://github.com/expressots/expressots/commit/20591ea164a95fd2bbe5caa3483fd25d3582c2d7))
- add unit test env validator ([4eb63d5](https://github.com/expressots/expressots/commit/4eb63d5f16f4dcc73c4b3dff56c9cd07ef4f4f0d))
- add unit test error module ([4442d8e](https://github.com/expressots/expressots/commit/4442d8e9130fd16ed5698c6d395adf391d5c6224))
- add unit test middleware, provider, db, dto ([65e88ce](https://github.com/expressots/expressots/commit/65e88ce942aa8053b2a2cf6b0ae8283538ae44f0))

## [2.11.0](https://github.com/expressots/expressots/compare/2.10.0...2.11.0) (2024-04-04)

### Features

- bump @types/node from 20.12.2 to 20.12.3 ([430ada9](https://github.com/expressots/expressots/commit/430ada937b04ad12ca26dad1decabffe0b5299ab))

### Bug Fixes

- update adpater version to latest ([89c671d](https://github.com/expressots/expressots/commit/89c671d2905ceea8877ee5cc6c6fc8ddae262549))
- update console tests ([c639466](https://github.com/expressots/expressots/commit/c6394663749fe4ebda9ce0b54ccaa7e83593d0df))
- upgrade tsconfig-paths from 4.1.2 to 4.2.0 ([fc373a6](https://github.com/expressots/expressots/commit/fc373a64d41174351439a356afd3708aba0e8661))
- upgrade tsconfig-paths from 4.1.2 to 4.2.0 ([e8f0d68](https://github.com/expressots/expressots/commit/e8f0d68a02999d8bcf9936c1973b62a9c97119ac))

### Code Refactoring

- appfactory class ([3fde40a](https://github.com/expressots/expressots/commit/3fde40a8754e22ad377e58d2c5a0b16fcf116dd0))
- rename items for standardization and improve doc ([d01f4d1](https://github.com/expressots/expressots/commit/d01f4d191a09716fde688404506ea7895efaf127))

## [2.10.0](https://github.com/expressots/expressots/compare/2.9.1...2.10.0) (2024-03-31)

### Features

- bump @commitlint/cli from 18.0.0 to 19.2.1 ([cbdf106](https://github.com/expressots/expressots/commit/cbdf106fc72605ecd8a66300cfe5951e50c3102c))
- bump @commitlint/config-conventional from 18.6.3 to 19.1.0 ([3e283c5](https://github.com/expressots/expressots/commit/3e283c5bc40ebaf1e4528e07a01fb10e552b33ab))
- bump @release-it/conventional-changelog from 7.0.1 to 7.0.2 ([5916d10](https://github.com/expressots/expressots/commit/5916d108e878b4104fbbede6f873e8c5ec533d81))
- bump @types/express from 4.17.17 to 4.17.21 ([9d3ce90](https://github.com/expressots/expressots/commit/9d3ce906b23918183df2f237fd5f2954564290d3))
- bump @types/node from 20.4.9 to 20.12.2 ([b62d698](https://github.com/expressots/expressots/commit/b62d698156fee5811eaa4b76f19786b36f476a8f))
- bump @typescript-eslint/eslint-plugin from 6.6.0 to 6.21.0 ([f03e326](https://github.com/expressots/expressots/commit/f03e326106777964229ed3b9fef3008a30751101))
- bump eslint from 8.48.0 to 8.57.0 ([c58c68b](https://github.com/expressots/expressots/commit/c58c68bc82b055b3a459b745b2906485d7968923))
- bump eslint-config-prettier from 9.0.0 to 9.1.0 ([6003fd9](https://github.com/expressots/expressots/commit/6003fd9c43d3b108cf23c2d5e882e85f9a86adb3))
- bump inversify from 6.0.1 to 6.0.2 ([dffffdd](https://github.com/expressots/expressots/commit/dffffddbf01181da7b117ffd37cf04324e65ac89))
- bump reflect-metadata from 0.2.1 to 0.2.2 ([eb606cd](https://github.com/expressots/expressots/commit/eb606cdb28bad0a62b1e88a906fbbba297518120))
- bump release-it from 16.1.5 to 16.3.0 ([ac94b32](https://github.com/expressots/expressots/commit/ac94b3274c9e1c0b6ffd3813bb3853f9b6648312))
- bump typescript from 4.9.5 to 5.4.3 ([2f7d8a3](https://github.com/expressots/expressots/commit/2f7d8a3c8640e91034b92dfdfc133006ac777155))
- bump vite from 4.5.0 to 5.2.7 ([c53a852](https://github.com/expressots/expressots/commit/c53a852d7701b49464deb0a5499faa17396bd5fc))
- bump vitest and @vitest/coverage-v8 ([dd561f8](https://github.com/expressots/expressots/commit/dd561f8b1caf163e453347d46ca7d40529bcd833))

### Bug Fixes

- update inversify, reflect-metadata and express version, remove vulnerabilites ([62a7e92](https://github.com/expressots/expressots/commit/62a7e923c40145bf9a8899007292c02035348dad))
- update typescript to 5.2.2 rm conflict on eslin-tstree ([26e160d](https://github.com/expressots/expressots/commit/26e160ddc37e35ce5ef80af62ddf539409ee8f1c))

### Code Refactoring

- separate template tests from core ([57e6a98](https://github.com/expressots/expressots/commit/57e6a9863cc4a27039a6ba5978d9eda678fc920c))
- update app provider opinionated template ([9e45fcd](https://github.com/expressots/expressots/commit/9e45fcd01c8351cc931522e18a30434294aae695))
- update express types ([6a546d2](https://github.com/expressots/expressots/commit/6a546d2b4a4d12c6f807591a71c33887acebd29c))
- update non opinionated template ([77dd2cc](https://github.com/expressots/expressots/commit/77dd2cc00cff014a006dc56b7fa6f76dce9be25b))
- update non opinionated template ([f9d3b16](https://github.com/expressots/expressots/commit/f9d3b169f7db2d09223f8e94d19e082b544e35c9))

## [2.9.1](https://github.com/expressots/expressots/compare/2.9.0...2.9.1) (2024-03-29)

### Bug Fixes

- add non opinionated scaffold schematics name change ([35cf0cb](https://github.com/expressots/expressots/commit/35cf0cb32c621d7b5112b0306b2001bb34c210ed))

### Code Refactoring

- add expressots project commands ([523cf19](https://github.com/expressots/expressots/commit/523cf1908f3ba36377738082bf24783e45117626))
- adjust expressots build, dev, prod ([7be37a7](https://github.com/expressots/expressots/commit/7be37a7b8291ea88ab69ce72b4723780d278d405))

## [2.9.0](https://github.com/expressots/expressots/compare/2.8.0...2.9.0) (2024-03-18)

### Features

- add plugin pattern on provider manager ([f56d5b3](https://github.com/expressots/expressots/commit/f56d5b3a2ebdcca8e61e91e831ce43e6e2a90c57))

### Bug Fixes

- change expressots version to latest ([d42f0c9](https://github.com/expressots/expressots/commit/d42f0c9987ffa7a8ecc213500e39364182ba800e))
- lock lib ver, add tsconfig to package ([298201c](https://github.com/expressots/expressots/commit/298201c1442821cf63f7ed788d7f76a6a7fe79e0))
- lock versions, update to es2021 ([1ca53ca](https://github.com/expressots/expressots/commit/1ca53ca8ad6e52aea136fe48a99aab389456de93))
- remove the appcontainer return dictionary method ([3dddb86](https://github.com/expressots/expressots/commit/3dddb86bf35e08e42f43c960e796756f2b938805))
- rename logger-service to logger.provider ([3344717](https://github.com/expressots/expressots/commit/33447175665ed36c3581143bc451bf27fb4b778b))

### Code Refactoring

- adjust core op template and add full example ([ca5a843](https://github.com/expressots/expressots/commit/ca5a8436ae5a2afb57f426f6dc8b8efa0050f6b1))
- non opinionated templated structure change ([8caf0d1](https://github.com/expressots/expressots/commit/8caf0d12b3751c61dfa16bb4a70722c64763ffcd))
- update eslint config inferrable types ([845101f](https://github.com/expressots/expressots/commit/845101fa6472ab4874a220ef63ea4e8296fbd7a6))

### Continuous Integrations

- add prepublish script ([7b1478e](https://github.com/expressots/expressots/commit/7b1478e7cf1ec44b63e9f1a99354e49cb4ddaa7d))

## [2.8.0](https://github.com/expressots/expressots/compare/2.7.0...2.8.0) (2024-3-5)

### Features

- add middleware handler, config and expresso ([df60183](https://github.com/expressots/expressots/commit/df601837a771662723f25f185622de8c912f6721))
- add provide annotation to abstract class ExpressMiddleware ([49e762e](https://github.com/expressots/expressots/commit/49e762e035053d67a977d54d9f448334e931134b))
- Added it into options wiring ([58e58c1](https://github.com/expressots/expressots/commit/58e58c11693d8dfc8e235bbc5b8d62aa35493ec9))
- Added multer middleware for expressots ([522db5d](https://github.com/expressots/expressots/commit/522db5d58dd4521fd03528cf4178cbbc951a0537))
- bump @commitlint/cli from 17.8.1 to 18.0.0 ([4ddcbd4](https://github.com/expressots/expressots/commit/4ddcbd49ffe65cfa7a15b253515bb7f3446046ee))
- bump @commitlint/config-conventional from 17.8.1 to 18.0.0 ([91e1237](https://github.com/expressots/expressots/commit/91e12370f9736188805df20d4f7da378720ac43b))
- bump husky from 8.0.3 to 9.0.11 ([#170](https://github.com/expressots/expressots/issues/170)) ([342983f](https://github.com/expressots/expressots/commit/342983fe59d6ccc409f887f7a1c8f65c9469a8d7))
- bump prettier from 3.0.3 to 3.1.1 ([#145](https://github.com/expressots/expressots/issues/145)) ([2e7b812](https://github.com/expressots/expressots/commit/2e7b81226c65468edacae51407ce56c78c66a85b))
- bump prettier from 3.1.1 to 3.2.5 ([#166](https://github.com/expressots/expressots/issues/166)) ([49c148c](https://github.com/expressots/expressots/commit/49c148c2fae6b4e0260650fbbcf559c69075d9bc))
- bump reflect-metadata from 0.1.14 to 0.2.1 ([#148](https://github.com/expressots/expressots/issues/148)) ([f444982](https://github.com/expressots/expressots/commit/f444982ccbedb75f3c26b982a2a5d5d336857aae))
- bump vite from 4.4.11 to 4.5.0 ([344161c](https://github.com/expressots/expressots/commit/344161cdf0cd7f54ffaa069023241aaea04d7c5d))
- comments addressed ([8c3f55a](https://github.com/expressots/expressots/commit/8c3f55a901874c1e9c33d415157fa0a2beab9c56))
- correct expresso middleware path ([0879c10](https://github.com/expressots/expressots/commit/0879c104810256f5143dcb2206579debaf0e6a97))
- Include multer as resolver ([056d4d9](https://github.com/expressots/expressots/commit/056d4d99801f9f4af2932bcee333a1fa652b45a8))
- remove getmiddleware pipeline from interface ([0577527](https://github.com/expressots/expressots/commit/057752754e257552eddebf031cf977f663b093ed))
- Remove multer dependency / Added dynamic multer usage behavior ([6a4530b](https://github.com/expressots/expressots/commit/6a4530be243c961e5bfe50340d2c41742332e186))
- Remove multer dependency with interface defined ([5a0acd2](https://github.com/expressots/expressots/commit/5a0acd228166efc2de8f4be7078c21ed6fd34634))
- Remove multer dependency with interface defined ([8133621](https://github.com/expressots/expressots/commit/8133621108bb7f2017088d59ae6145da8606ebf7))
- update reflect metadata on templates ([#152](https://github.com/expressots/expressots/issues/152)) ([75a3312](https://github.com/expressots/expressots/commit/75a33122e0f468b9e28040b8e7eb6747252e4c6b))

### Bug Fixes

- interface types and middleware return multer ([b5223fd](https://github.com/expressots/expressots/commit/b5223fdc22eaaf1cb9b315b2aa77ad0e615e8ed3))
- remove codesee build ([#177](https://github.com/expressots/expressots/issues/177)) ([812e06d](https://github.com/expressots/expressots/commit/812e06da1b91cc7a4b0685ec70b0f0de1bd4517b))

## [2.7.0](https://github.com/expressots/expressots/compare/2.6.0...2.7.0) (2023-10-17)

### Features

- add db in memory as provider ([b656f22](https://github.com/expressots/expressots/commit/b656f2297e0e985dd5184c611f795edddf6c5b2d))
- modify IMemoryDB interface name ([fd1d440](https://github.com/expressots/expressots/commit/fd1d440eb947f377955bfc2a969d3e7ca4ffaa3e))

### Bug Fixes

- remove db in memory from template opinionated ([0516c8c](https://github.com/expressots/expressots/commit/0516c8c4e9c0e1a4b8aae3fab5842136a0565a39))

### Tests

- improve collocation and fix console tests ([52bdf98](https://github.com/expressots/expressots/commit/52bdf98cfcbbffc58841b1b67c6ce2a1f6fe308b))

## [2.6.0](https://github.com/expressots/expressots/compare/2.5.0...2.6.0) (2023-10-09)

### Features

- Added express-session middleware for expressots ([9d0c79f](https://github.com/expressots/expressots/commit/9d0c79f7c4b18cfcac17443c7f76c4384a563471))
- bump vite from 4.4.10 to 4.4.11 ([45c8a80](https://github.com/expressots/expressots/commit/45c8a804e85875743cc18d95ec5441e19b7df7d3))

### Bug Fixes

- Auto setup husky with project setup and installation ([dcdc279](https://github.com/expressots/expressots/commit/dcdc279f9dffe82e739396df763f494c97a3e914))
- remove prepare husky install from lib ([ba9b536](https://github.com/expressots/expressots/commit/ba9b5363904a7d8981ec49705d5fbf22e20c8dbd))
- typo ([079aad6](https://github.com/expressots/expressots/commit/079aad6c125fcd100cde5cf98ce84125e7381879))

## [2.5.0](https://github.com/expressots/expressots/compare/2.4.0...2.5.0) (2023-10-04)

### Features

- bump vite from 4.4.9 to 4.4.10 ([5be4adc](https://github.com/expressots/expressots/commit/5be4adc18d84c3affa57d248dd07801bda4dd5b9))
- bump vitest from 0.34.5 to 0.34.6 ([11ca77f](https://github.com/expressots/expressots/commit/11ca77f29d19d1de05b2ae2a56b9e306311621bf))
- **core:** add helmet middleware ([7648afb](https://github.com/expressots/expressots/commit/7648afb68054c1e69990f7d33efe35ec4d99b464)), closes [#107](https://github.com/expressots/expressots/issues/107)

### Bug Fixes

- adjust interface, remove duplicated helmet registry ([376c065](https://github.com/expressots/expressots/commit/376c0654d655ee8d29c0649d83ec6fb7cf860791))
- remove duplicate optionslhelmet interface ([93bfdea](https://github.com/expressots/expressots/commit/93bfdea0057614b0a2e449817fb095ed23112011))

## [2.4.0](https://github.com/expressots/expressots/compare/2.3.0...2.4.0) (2023-10-01)

### Features

- add interface for `express-rate-limit` ([86cf5d2](https://github.com/expressots/expressots/commit/86cf5d2d2bdbdd4acdd6f4a0597634790d99f972))
- implement `express-rate-limit` in service ([e31a5f4](https://github.com/expressots/expressots/commit/e31a5f47b67ac01795b6ac64e639cd53078f8048))

### Bug Fixes

- add App container all tests ([d6c8212](https://github.com/expressots/expressots/commit/d6c8212ec80fe239b38e4ff592ed0be3e507cd99))
- add cjs as default build ([d16cfa5](https://github.com/expressots/expressots/commit/d16cfa50238c2e299fffaf079fb62847de94e7d8))
- add code coverage configuration ([3676e32](https://github.com/expressots/expressots/commit/3676e328833bd92ea7ebe28b567195bbd5c25bb2))
- adjust reporter to text, html, json ([04acb04](https://github.com/expressots/expressots/commit/04acb04c2e9229f0531ffb990f22665d94506f2c))
- remove adapter peer dependecy ([bad171b](https://github.com/expressots/expressots/commit/bad171be98f3b2ec58c3793836ba2000c3727dbc))
- resolves all current issues ([877c121](https://github.com/expressots/expressots/commit/877c1216405e35b3b90f61caf13d73b20202eac5))

### Documentation

- add jsdoc to interfaces ([228d190](https://github.com/expressots/expressots/commit/228d190f7ca58c71e5bcd1f03ecf70b2e7fdbe03))

### Code Refactoring

- add types to default params ([b366e14](https://github.com/expressots/expressots/commit/b366e14d2b7d9322b4ea92ae3afdfbb834e42e16))
- eliminate duplicate return statements ([b57fa85](https://github.com/expressots/expressots/commit/b57fa8517c5656fed71b73cc3c2b65834c8d8833))
- revert changes due to future features ([89fce01](https://github.com/expressots/expressots/commit/89fce01f08ebd1539471e51808040e4383c3e6f4))

## [2.3.0](https://github.com/expressots/expressots/compare/2.2.1...2.3.0) (2023-09-25)

### Features

- add morgan middleware ([ffe5f36](https://github.com/expressots/expressots/commit/ffe5f36b447f7fafd3a44c90a304b3b9c5ec4481))
- bump vitest from 0.34.4 to 0.34.5 ([e1a1da5](https://github.com/expressots/expressots/commit/e1a1da51ab35bf6bb24ba9073b270a490ab331d8))

### Bug Fixes

- add IMorgan interface to serve it types ([adb29e5](https://github.com/expressots/expressots/commit/adb29e505af79cf998f1288085695dfee8e5680d))

## [2.2.0](https://github.com/expressots/expressots/compare/2.1.0...2.2.0) (2023-09-21)

### Features

- add middleware based routing ([3d7720e](https://github.com/expressots/expressots/commit/3d7720e21807117333d60e7f2b7bb01789b96060))
- add serve-favicon middleware ([024bdc4](https://github.com/expressots/expressots/commit/024bdc4d8d4f9890175975d052ca09c5b4e245cf))
- add serve-favicon middleware ([0733697](https://github.com/expressots/expressots/commit/0733697ed66a7133e60ec6fa09bdaeb0bf1985d7))

### Bug Fixes

- add chore message to pre-commit hook ([45ae428](https://github.com/expressots/expressots/commit/45ae428652bb6e4f49cb2a6334686be0dee3669d))
- add middleware validation based on path ([7035153](https://github.com/expressots/expressots/commit/7035153dededd3ca7c5159544f4ab79baee2c4d7))
- re-write cp, mv and rm improving performance ([68d68ad](https://github.com/expressots/expressots/commit/68d68ad11385ca783fa5c51e3092937a6f898ac6))
- update contribute_howto doc ([4bf6e12](https://github.com/expressots/expressots/commit/4bf6e121091e894a7675ff78959ab4647ec04f6d))
- update contribute_howto doc ([fbbe47d](https://github.com/expressots/expressots/commit/fbbe47d6df76211fadd736fab864aa41e0313ec9))
- update templates for v2 scaffold ([74811f3](https://github.com/expressots/expressots/commit/74811f3ac54610be7367de75f37363dc0c107dbc))

### Build System

- **scripts:** add cross platform build scripts ([e6cecbc](https://github.com/expressots/expressots/commit/e6cecbc6b7a309f00aa6cd60f6d8207dc8d4c5cb))
- **scripts:** add cross platform build scripts ([8b5c133](https://github.com/expressots/expressots/commit/8b5c133e4e28d67b8a7edca5b04bfe04a6d12540))

## [2.1.0](https://github.com/expressots/expressots/compare/2.0.0...2.1.0) (2023-09-16)

### Features

- add cookie-parser middleware ([2fe9377](https://github.com/expressots/expressots/commit/2fe93776423355503211a0d96f2b1952e3bc6320))
- add cookie-parser middleware ([a53a0c2](https://github.com/expressots/expressots/commit/a53a0c2e23dafc188286cd0ff5a6145cf3416ad0))
- add cookie-session middleware ([323c2d3](https://github.com/expressots/expressots/commit/323c2d32c5e4a9c78f19fe47807f323139fb306a))
- add cookie-session middleware ([60ac1fa](https://github.com/expressots/expressots/commit/60ac1fa36b2a8388983be0ab8f2d8a1696089d78))

### Bug Fixes

- create folder for interface and print pck name instead of curated name ([2a47508](https://github.com/expressots/expressots/commit/2a47508f5170950ddd8b471fffc8d43a8fb57e32))

## [2.0.0](https://github.com/expressots/expressots/compare/1.9.1...2.0.0) (2023-09-14)

### Features

- add middleware resolver ([23b8d9f](https://github.com/expressots/expressots/commit/23b8d9ff8f0c8b4bb893f4fd0d7f39afcb7dd1cd))
- add app factory
- add services layer
- add middleware interfaces for cors, compression, bodyparser and generic middleware
- add configurable error handler
- separate expressjs from core library in its own library called adapter-express
- created provider mechanism to share resources between multiple adapters
- eliminate chalk, inversify utils dependencies
- create a logger system using stdout

### Code Refactoring

- refactor error handling
- remove winston lib for loggin ([5868bc9](https://github.com/expressots/expressots/commit/5868bc949f2242f0a9bfe5483642bb3878cc0156))
- removing unnecessary dependencies ([fdd43e0](https://github.com/expressots/expressots/commit/fdd43e0f280024b8e4b53f392ea56842a091898e))

## [1.9.1](https://github.com/expressots/expressots/compare/1.9.0...1.9.1) (2023-09-14)

### Bug Fixes

- add peer dependency @expressots/adapter-express ([874db40](https://github.com/expressots/expressots/commit/874db402af7bac8d5ac638fc206f3daf9f707fc3))
- change esm config to modeule interop ([32f04b5](https://github.com/expressots/expressots/commit/32f04b5bc7da6c515df70b0156f2f5cadd5526ac))
- change esm config to modeule interop ([978b168](https://github.com/expressots/expressots/commit/978b1685aa18c0573313ee96049159a1c95c4d87))
- opinionated template app provider services ([bcb55ca](https://github.com/expressots/expressots/commit/bcb55caf1e5a0ff053b5aaf89a79ef4537b38161))
- using adapter-express dependency ([84b0348](https://github.com/expressots/expressots/commit/84b03486193632b84e46e670bd44c6f8a01ebaa4))

### Code Refactoring

- create express adapter platform ([784beaa](https://github.com/expressots/expressots/commit/784beaaea9247e304abada8ebd33c673199e35f9))
- expose app base class for adapter ([36d8dec](https://github.com/expressots/expressots/commit/36d8dec0435a2456d1b9e1d5dca5bfb8956cfdea))

## [1.9.0](https://github.com/expressots/expressots/compare/1.8.1...1.9.0) (2023-09-12)

### Features

- add pck resolver & remove chalk dependency ([6bbd415](https://github.com/expressots/expressots/commit/6bbd415937159e419116b6ade8f9852c3251fbf4))
- bump vitest from 0.34.3 to 0.34.4 ([#92](https://github.com/expressots/expressots/issues/92)) ([89dc682](https://github.com/expressots/expressots/commit/89dc682c7047897f01fd7770591b6ffea689d137))

### Bug Fixes

- disable console.spec to be refactored ([22a54bd](https://github.com/expressots/expressots/commit/22a54bdb7f0c2032d3b0e0f935ce48d73e665e84))
- dto validator json structure per property ([a8fbe40](https://github.com/expressots/expressots/commit/a8fbe409647140e867f930a882fd395df45d6de7))
- export console for testing ([d3f2c07](https://github.com/expressots/expressots/commit/d3f2c07ca2df0176fabed04172ce4ff684c91c9c))
- opinionated template logger.error function ([073f4e1](https://github.com/expressots/expressots/commit/073f4e154732fa3fed9492ec772c36894bc3cf48))
- replace dto interface for class opinionated template ([3e99d7c](https://github.com/expressots/expressots/commit/3e99d7c5492ff64701e754ec845a0410da442296))
- use new report utility in usecases ([#91](https://github.com/expressots/expressots/issues/91)) ([d1477b2](https://github.com/expressots/expressots/commit/d1477b24f932e354fb55373e8e73fe9155289486))

### Code Refactoring

- update type from any to number ([#90](https://github.com/expressots/expressots/issues/90)) ([5e34a44](https://github.com/expressots/expressots/commit/5e34a44d8bd353b8d3834f198f36bf73aa521845))

## [1.8.1](https://github.com/expressots/expressots/compare/1.8.0...1.8.1) (2023-09-10)

### Bug Fixes

- add generic in memory db and virtual table analysis ([#86](https://github.com/expressots/expressots/issues/86)) ([29541f9](https://github.com/expressots/expressots/commit/29541f997e47c8ac5f8cafbb0195c34c904454f4))

### Continuous Integrations

- config test workflow and setup vitest ([#88](https://github.com/expressots/expressots/issues/88)) ([67316ce](https://github.com/expressots/expressots/commit/67316cece977f04f9750a5a5af6cd88dfc695e0d))

## [1.8.0](https://github.com/expressots/expressots/compare/1.7.0...1.8.0) (2023-09-05)

### Features

- add benchmark folder ([#83](https://github.com/expressots/expressots/issues/83)) ([30cb1f9](https://github.com/expressots/expressots/commit/30cb1f922f980de23b0e8e896b552a0708075201))
- bump prettier from 3.0.1 to 3.0.2 ([#74](https://github.com/expressots/expressots/issues/74)) ([a66f80d](https://github.com/expressots/expressots/commit/a66f80d36967cc6112a30f422ec34a8dcb3efd66))
- bump prettier from 3.0.2 to 3.0.3 ([#80](https://github.com/expressots/expressots/issues/80)) ([59af991](https://github.com/expressots/expressots/commit/59af99177edc371c5608761c6b3f438806aba898))

### Bug Fixes

- increase the event range for graceful shutdown ([#76](https://github.com/expressots/expressots/issues/76)) ([8e88c7e](https://github.com/expressots/expressots/commit/8e88c7e2f1f0b2091c013885a823bbda533de62b))
- remove verb should from unit tests labels ([#78](https://github.com/expressots/expressots/issues/78)) ([f37d028](https://github.com/expressots/expressots/commit/f37d02878cbf2587028d7c61ecc35c4981721eab))
- update readme ([c1f0bcd](https://github.com/expressots/expressots/commit/c1f0bcd341284b4259454b579ccaf35091b1e2e1))

## [1.7.0](https://github.com/expressots/expressots/compare/1.6.0...1.7.0) (2023-08-14)

### Features

- bump @release-it/conventional-changelog from 5.1.1 to 6.0.0 ([#61](https://github.com/expressots/expressots/issues/61)) ([634304b](https://github.com/expressots/expressots/commit/634304b8228a0c6f4a4e8298961f46e4bd5c9b7c))
- bump @types/node from 18.17.4 to 20.4.9 ([#72](https://github.com/expressots/expressots/issues/72)) ([31a887d](https://github.com/expressots/expressots/commit/31a887d3a33923dba4c8d952ec60046e21f08361))

### Bug Fixes

- add `options` parameter to `AppContainer` ([#73](https://github.com/expressots/expressots/issues/73)) ([804d5cd](https://github.com/expressots/expressots/commit/804d5cd568830584322d877b91dffaed8c952e56))

## [1.6.0](https://github.com/expressots/expressots/compare/1.5.1...1.6.0) (2023-08-07)

### Features

- add community ideas form ([#43](https://github.com/expressots/expressots/issues/43)) ([e23c936](https://github.com/expressots/expressots/commit/e23c9360cec22f21a8f44e04b290cf6aa23aef17))
- add dependabot for fetch new version of dependencies ([#60](https://github.com/expressots/expressots/issues/60)) ([9ea1033](https://github.com/expressots/expressots/commit/9ea1033809eb19f50ae779824e5e428710c4480d))
- add prisma provider configuration types in ExpressoConfig ([#71](https://github.com/expressots/expressots/issues/71)) ([4a189a2](https://github.com/expressots/expressots/commit/4a189a2d85aed320d97fff4aebc48dcb0e125adf))
- bump prettier from 3.0.0 to 3.0.1 ([#68](https://github.com/expressots/expressots/issues/68)) ([b555e19](https://github.com/expressots/expressots/commit/b555e19698fd102c681b50a96e99ad37b399bae7))
- **prettier:** add a prettier config and run it in the core package ([#58](https://github.com/expressots/expressots/issues/58)) ([2ac367b](https://github.com/expressots/expressots/commit/2ac367b3c5911216a1ffb9b542ae4bb418227eba))

### Bug Fixes

- add workflow for auto project and label ([#44](https://github.com/expressots/expressots/issues/44)) ([1306d18](https://github.com/expressots/expressots/commit/1306d181bc904384a3edea0be219bba891b865cf))

## [1.5.1](https://github.com/expressots/expressots/compare/1.5.0...1.5.1) (2023-07-16)

### Bug Fixes

- add 404 on opinionated template user usecases ([#41](https://github.com/expressots/expressots/issues/41)) ([e2920cc](https://github.com/expressots/expressots/commit/e2920cce79eaad3fc5f031f45375312cba790103))

## [1.5.0](https://github.com/expressots/expressots/compare/1.5.0-dev...1.5.0) (2023-07-12)

### Features

- add render engine for handlebars ([1257fe0](https://github.com/expressots/expressots/commit/1257fe08ec0bf9096af1927caddf6fa2a8d481e8))

## [1.5.0](https://github.com/expressots/expressots/compare/v1.4.2...v1.5.0) (2023-07-11)

### Features

- add render engine mechanic and handlebars sup ([#37](https://github.com/expressots/expressots/issues/37)) ([c9f1c61](https://github.com/expressots/expressots/commit/c9f1c616c3480575c013e1e3e6b397e9b6870fb2))

### Bug Fixes

- remove npm auto publish from ci ([#35](https://github.com/expressots/expressots/issues/35)) ([c7145aa](https://github.com/expressots/expressots/commit/c7145aa5b7e99ee774141824437c30df9e3f4882))

## [1.4.2](https://github.com/expressots/expressots/compare/v1.4.1...v1.4.2) (2023-06-19)

### Bug Fixes

- error handling ([#34](https://github.com/expressots/expressots/issues/34)) ([0c8bdc8](https://github.com/expressots/expressots/commit/0c8bdc8b933f64b76299396429162c0acae24feb))
- remove exclude pattern ([#33](https://github.com/expressots/expressots/issues/33)) ([9f5461b](https://github.com/expressots/expressots/commit/9f5461be50eaf4c0aa60952eef7e120228740287))
- update cicd ([#32](https://github.com/expressots/expressots/issues/32)) ([c6e4820](https://github.com/expressots/expressots/commit/c6e4820bd20b8c1fc43cbc80ddb609031d893f36))
- update usecases to the new error handling ([1471e25](https://github.com/expressots/expressots/commit/1471e252f9e05f4a1f034a95d248c27cdbb306cd))

## [1.4.1](https://github.com/expressots/expressots/compare/v1.4.0...v1.4.1) (2023-06-14)

### Bug Fixes

- add user crud, remove ping, app.container ([befb447](https://github.com/expressots/expressots/commit/befb44720185d95fab2d275f79d5d5152cba2836))
- correct bootstrap function name ([1b99dcc](https://github.com/expressots/expressots/commit/1b99dcc0a3910fcc490a19db169f3799e95ca175))
- report known error in middleware ([#31](https://github.com/expressots/expressots/issues/31)) ([3790e24](https://github.com/expressots/expressots/commit/3790e24e9c30f3823a5b88eb4525cc892d5866df))
- update .env.example ([90c0375](https://github.com/expressots/expressots/commit/90c0375763d5d942332a6217fa23c17d4f2d7260))
- update changelog ([4e117b9](https://github.com/expressots/expressots/commit/4e117b9e4463374705fee83707444e0a112b656b))
- update core and template readme ([b2cc461](https://github.com/expressots/expressots/commit/b2cc461e730a24e7cadd323266fa1c862af7cf65))
- update non-op template app.container ([11a3938](https://github.com/expressots/expressots/commit/11a3938a8e1fa24e95da33cad0761967c9d6cd8e))
- update response type on controllers ([8ca9f5e](https://github.com/expressots/expressots/commit/8ca9f5eac99a3a921c7b6c39fb8129cee4670889))
- update singleton decorator in dbInmemory ([61bd590](https://github.com/expressots/expressots/commit/61bd590d06b96d297e6da8f92638df1ee8edce6b))

## [1.4.0](https://github.com/expressots/expressots/compare/v1.3.0...v1.4.0) (2023-05-14)

- add DI (dependency injection) singleton, transient, scope to container, providers, entities, etc

### Bug Fixes

- update sponsor link on package
- add example with controller only ([11b4ce3](https://github.com/expressots/expressots/commit/11b4ce3124482122a4f47fb27b7a1b1e02731621))
- opinionated template ientity id ([dd50ca0](https://github.com/expressots/expressots/commit/dd50ca0926c98890cbe1342f804ca34152c4a9f9))

## [1.3.0](https://github.com/expressots/expressots/compare/v1.2.1...v1.3.0) (2023-04-21)

### Features

- add user repository as singleton provider in opinionated template ([#24](https://github.com/expressots/expressots/issues/24)) ([3b5bded](https://github.com/expressots/expressots/commit/3b5bded07769d51f69b481e4b5e9b45c27d13a69))

### Bug Fixes

- add gitignore on opinionated template ([315d355](https://github.com/expressots/expressots/commit/315d355ed87eb6be85daddc250289d5e0d41cd21))
- findall use case query db in memory ([ff8feea](https://github.com/expressots/expressots/commit/ff8feeaf36d0b74eebd9ab4e22f1910cff0a4df8))
- the number of constructor arguments ([ccf2a48](https://github.com/expressots/expressots/commit/ccf2a4878e795e0182608546eae8cd83e3bea775))
- update core pkg templates to always download latest ([ca443eb](https://github.com/expressots/expressots/commit/ca443eb6be103725c73442f49e2fec14d797bba1))

## [1.2.1](https://github.com/expressots/expressots/compare/v1.2.0...v1.2.1) (2023-04-18)

### Features

- add bug report template ([8a160c4](https://github.com/expressots/expressots/commit/8a160c4b0b53be39a0fa42315936291be6694c8c))
- add feature request template ([9d264c6](https://github.com/expressots/expressots/commit/9d264c68e44fee754c906846aaa7a7c89cb6b571))

### Bug Fixes

- add expresso config ([086ba59](https://github.com/expressots/expressots/commit/086ba59aba1d430877c3807eb77df9460413dbce))
- add PR template ([1ce4b65](https://github.com/expressots/expressots/commit/1ce4b651a16d602ed459049eeac4200bb80e7651))
- config-path for build ([72d8086](https://github.com/expressots/expressots/commit/72d8086cc1067add1a3d69c8c13bc5b5d6b7e024))
- expose express.json() config ([717f677](https://github.com/expressots/expressots/commit/717f6779e033d0e616f7fd464b81edb6bf95c1a9))
- template import errors from dtos ([#25](https://github.com/expressots/expressots/issues/25)) ([471e311](https://github.com/expressots/expressots/commit/471e3114a4afa9a9dc4af16b872e75f6ef436ae3))
- update doc contributor ([75cc0cc](https://github.com/expressots/expressots/commit/75cc0cc6f7a0b0527b566c5a4e842c9d13c68ee9))
- update expressots version ([e170a1f](https://github.com/expressots/expressots/commit/e170a1fd1aab61fd2403707a54c8b027139eb26c))
- update jest config ([6b33fd6](https://github.com/expressots/expressots/commit/6b33fd6117d32a29d2516831b3a8e7ecd16dfb65))
- update non-opinionated config ([1b10e0e](https://github.com/expressots/expressots/commit/1b10e0e3ba9f679b2cc59d4c3ec75a8c2e238d43))
- update opinionated template ([b7bde50](https://github.com/expressots/expressots/commit/b7bde50ec10b9ad9c2d855d1189ad3ccf4e68108))
- update opinionated template ([cae55a0](https://github.com/expressots/expressots/commit/cae55a04d1282c08668ee5ef12b9976400e2acfd))
- update templates ([e58af09](https://github.com/expressots/expressots/commit/e58af0995c8f71ad104d1cc4cab79e74ba257bb1))
- update test coverage path ([0804c5c](https://github.com/expressots/expressots/commit/0804c5c4b6fd4437a69330a40621408273ffdfac))

## [1.2.0](https://github.com/expressots/expressots/compare/v1.1.0...v1.2.0) (2023-04-08)

### Features

- add doc & config types for cli ([a72db25](https://github.com/expressots/expressots/commit/a72db25088a8c2d0a18cd8fc71dde40e01cd4c22))

### Bug Fixes

- template folder path issue ([babdce9](https://github.com/expressots/expressots/commit/babdce9367f85ddd2075c4bed854ab83ee339add))

## [1.1.1](https://github.com/expressots/expressots/compare/v1.1.0...v1.1.1) (2023-04-04)

### Bug Fixes

- template folder path issue ([babdce9](https://github.com/expressots/expressots/commit/babdce9367f85ddd2075c4bed854ab83ee339add))

## [1.1.0](https://github.com/expressots/expressots/compare/v1.1.0-42-gc6f184868daa1b6862337621c69b5370b70a2772...v1.1.0) (2023-03-31)

## [1.2.0](https://github.com/expressots/expressots/compare/v1.1.0-41-gf2a0fd59ba849c6ee880121d773da15fe2580cb1...v1.2.0) (2023-03-31)

## [1.1.0](https://github.com/expressots/expressots/compare/v1.1.0-39-g71dbe2f089dcef87a2d71c00043eeb7ce4427771...v1.1.0) (2023-03-31)

## [1.1.0](https://github.com/expressots/expressots/compare/v1.1.0-37-g3e82d383af42099e2d3b0b347916e21dbbdd93c9...v1.1.0) (2023-03-31)

## [1.2.0](https://github.com/expressots/expressots/compare/v1.1.0-35-g27548a8d24a0891d1d04fca1ba131ad585fba5ef...v1.2.0) (2023-03-31)

- feat: add cjs/esm (92f858f)

## [1.1.0](https://github.com/expressots/expressots/compare/v1.1.0-32-gd0aa36eefab521c3be83d72c873e3d34d4ea88eb...v1.1.0) (2023-03-31)

## [1.2.0](https://github.com/expressots/expressots/compare/v1.1.0-27-g56b160429e341c190355e4003901cb8b0ddbe792...v1.2.0) (2023-03-31)

## [1.1.0](https://github.com/expressots/expressots/compare/v0.0.2...v1.1.0) (2023-02-19)

### Features

- add eslint prettier config ([906cdcc](https://github.com/expressots/expressots/commit/906cdcc0ebf00bee55c8cab66e95dd74c9296cb8))
- add opinionated template ([d1eb222](https://github.com/expressots/expressots/commit/d1eb222016c809a1a4576cce5b51660d55ad7c19))
- add readme ([557e1ff](https://github.com/expressots/expressots/commit/557e1ffcd41d1e482372183a0ea72820531740d7))
- update 01_base template ([d289c57](https://github.com/expressots/expressots/commit/d289c5752bb78ad6bce7f35fcdb7019e7cc38b6a))

### Bug Fixes

- add ping controller ([ca7b005](https://github.com/expressots/expressots/commit/ca7b005be099eadc35b5e6b96aaf82c0e3840c81))
- fix index.js main on package ([26596b7](https://github.com/expressots/expressots/commit/26596b7982143e63186461bde1324a81a8901446))
- fix jest compilation error ([9c5be2e](https://github.com/expressots/expressots/commit/9c5be2e8a1dc062618d048183dfeef08d67d8e70))
- fix release tag pipeline ([#12](https://github.com/expressots/expressots/issues/12)) ([d2a5491](https://github.com/expressots/expressots/commit/d2a5491dce149feb2a7b143d57ba1e08d8a2d68b))
- logo update on doc ([b2fe55b](https://github.com/expressots/expressots/commit/b2fe55b54fcac09bf261b5ea5cab4ebdbe20dee1))
- logo update on doc, build update ([b36889d](https://github.com/expressots/expressots/commit/b36889d513ed07678b43f7107ef9cd49ab5f8afa))
- non opinionated folder and prettier ([61d1e1b](https://github.com/expressots/expressots/commit/61d1e1b45e9bd240d4a6fd12a71f814e0426a436))
- prettier eslint jest setup ([0f29452](https://github.com/expressots/expressots/commit/0f29452c796abefe205ece8b943efda24b383905))
- remove test-app ([767c7a5](https://github.com/expressots/expressots/commit/767c7a54ea65c228a94ba3d63e5b6739c474a96e))
- set pipeline only pr merge ([2936442](https://github.com/expressots/expressots/commit/293644285f4dd611ab6b600c462a6559f9625605))
- update main remove index.js ([8b40b11](https://github.com/expressots/expressots/commit/8b40b11c51da728db4f8760e75fee1e2724e98e0))
- update readme ([a2ef784](https://github.com/expressots/expressots/commit/a2ef7849a1c1466f8737f263ad1728f5d30b25ec))

## [0.0.7](https://github.com/expressots/expressots/compare/v0.0.2...v0.0.7) (2023-02-18)

### Bug Fixes

- fix release step ([6e4d7b9](https://github.com/expressots/expressots/commit/6e4d7b956833cf9f956c4dbb0e063d9e50f92e3e))
- fix release tag pipeline ([#12](https://github.com/expressots/expressots/issues/12)) ([d2a5491](https://github.com/expressots/expressots/commit/d2a5491dce149feb2a7b143d57ba1e08d8a2d68b))
- set pipeline only pr merge ([2936442](https://github.com/expressots/expressots/commit/293644285f4dd611ab6b600c462a6559f9625605))

## [0.0.6](https://github.com/expressots/expressots/compare/v0.0.2...v0.0.6) (2023-02-17)

### Bug Fixes

- fix pipeline release ([69e3fc4](https://github.com/expressots/expressots/commit/69e3fc497b8b4c79556663a768c1aab417c5bca6))
- fix release tag pipeline ([#12](https://github.com/expressots/expressots/issues/12)) ([d2a5491](https://github.com/expressots/expressots/commit/d2a5491dce149feb2a7b143d57ba1e08d8a2d68b))
- set pipeline only pr merge ([2936442](https://github.com/expressots/expressots/commit/293644285f4dd611ab6b600c462a6559f9625605))

## [0.0.5](https://github.com/expressots/expressots/compare/v0.0.2...v0.0.5) (2023-02-17)

### Bug Fixes

- fix pipeline on push ([da20e93](https://github.com/expressots/expressots/commit/da20e93665a7fd51f449f0c6ae71cd485028d1f4))
- fix release tag pipeline ([#12](https://github.com/expressots/expressots/issues/12)) ([d2a5491](https://github.com/expressots/expressots/commit/d2a5491dce149feb2a7b143d57ba1e08d8a2d68b))
- set pipeline only pr merge ([2936442](https://github.com/expressots/expressots/commit/293644285f4dd611ab6b600c462a6559f9625605))

## [0.0.4](https://github.com/expressots/expressots/compare/v0.0.2...v0.0.4) (2023-02-17)

### Bug Fixes

- fix release tag pipeline ([#12](https://github.com/expressots/expressots/issues/12)) ([d2a5491](https://github.com/expressots/expressots/commit/d2a5491dce149feb2a7b143d57ba1e08d8a2d68b))
- set pipeline only pr merge ([2936442](https://github.com/expressots/expressots/commit/293644285f4dd611ab6b600c462a6559f9625605))
- update pipeline ([27dd961](https://github.com/expressots/expressots/commit/27dd961230f5cd2b1b02937f8c77ead9e983e537))

## [0.0.3](https://github.com/expressots/expressots/compare/v0.0.2...v0.0.3) (2023-02-17)

### Bug Fixes

- fix release tag pipeline ([ed03d24](https://github.com/expressots/expressots/commit/ed03d24e2696279aa04c8988e2c52ba7209a7bbd))
- set pipeline only pr merge ([2936442](https://github.com/expressots/expressots/commit/293644285f4dd611ab6b600c462a6559f9625605))

## [0.0.2](https://github.com/expressots/expressots/compare/v0.1.1...v0.0.2) (2023-02-17)

### Bug Fixes

- fix pipeline for tag name ([b9ec52d](https://github.com/expressots/expressots/commit/b9ec52dc065763185f69364d8f083b1a95fa37e0))

## [0.0.1](https://github.com/expressots/expressots/compare/v0.1.1...v0.0.1) (2023-02-17)

### Bug Fixes

- fix pipeline for tag name ([b9ec52d](https://github.com/expressots/expressots/commit/b9ec52dc065763185f69364d8f083b1a95fa37e0))
