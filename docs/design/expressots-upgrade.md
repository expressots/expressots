# Design: `expressots upgrade`

- **Status:** Proposed; the maintainer approves it before anyone builds it
- **Date:** 2026-12-22
- **Scope:** Item 7 of [What 4.6.0 has to build](../rfcs/2026-12-05-v5-decorator-first-api.md#what-460-has-to-build). The RFC's "Rewritten" and "Reported, not rewritten" lists are the boundary; anything added here says so.

## Summary

`expressots upgrade` rewrites a v4 project to `@expressots/core/next`, one module at a time, and names what it leaves.

| Decision       | Choice                                                                                                 |
| -------------- | ------------------------------------------------------------------------------------------------------ |
| Engine         | The TypeScript compiler API, loaded from the project, making small text edits                          |
| Default        | Dry run. `--write` changes files                                                                       |
| Unit           | A module with everything it injects: all of it moves to v5, or none of it                              |
| Safety         | Known shapes only; the result must type-check and pass `check`, or the files go back                   |
| What it leaves | A finding with a `rule`, a place and a `fix`. Most fixes can be made in v4 first, with its tests green |
| Weight         | No new dependency, nothing in `@expressots/core/next`                                                  |

**The main obstacle.** 14 of the 15 projects in `examples/` call `this.Middleware.applyPreset("api")`: helmet, CORS and a rate limit. v5 has none of the three. Upgraded silently, almost every application would lose them ([question 1](#7-decisions)).

### Against the five tests

| Test         | How the design meets it                                                                                                                                |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Speed        | The output is what the v5 template teaches; stateless providers become singletons (1.1 µs less per request). The proof takes about 1 s on the template |
| Competitors  | Upgraded routes run on v5's own path, with no adapter or shim, so v5's figures against Hono apply to them                                              |
| Tokens       | An agent reads findings, not files. Three options in all. Section 5 measures it                                                                        |
| AI awareness | Every refusal has a rule, a line and a fix, as text and as JSON. Wiring is proved before writing, not at the first request                             |
| Security     | Unknown code is never guessed. No route opens, no guard drops, no middleware is lost unsaid. No network, no install, no new dependency                 |

**Where two tests conflict, security wins**, twice: lost middleware blocks although that costs an agent a turn, and authenticators are never rewritten although a project with working guards always has one.

### What was run for this design

Node 22.24, TypeScript 5.9.3, packages built from this branch. The "after" code of section 3 compiles with `experimentalDecorators` on and off, and its routes answered as shown.

| Checked                                           | v4                                              | v5                                                                                     |
| ------------------------------------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------- |
| `POST` with no status declared                    | 201                                             | 200                                                                                    |
| `PUT` returning a value, no status declared       | 204, value dropped                              | 200 with the value                                                                     |
| `status: 204` and a returned value                | 204, value dropped                              | 204, value dropped, on Node and through `app.handler()`                                |
| `GET` returning `undefined` or `null`             | **404**                                         | **204**; `null`: **200**, `null`                                                       |
| `POST` returning a string, or nothing             | 201                                             | **200**, or **204**, also with `status: 201`                                           |
| `@param("id") id: number`                         | number under `tsc`, string under `tsx`          | what the schema gives                                                                  |
| A counter in a controller field, two requests     | 1, 1 (a controller per request)                 | throws: frozen                                                                         |
| An array in a controller field, two requests      | not run; new per request, as the counter        | **1, 2**: freezing is shallow, so callers share it                                     |
| Handlers with priority `10` and none              | 10 first (the default is 100; read in the code) | none first (the default is 0)                                                          |
| `@onEvent` class injecting a `@provide()` class   | works (read in the code)                        | stops: EXP1003                                                                         |
| Request through 2 providers, no HTTP, median of 9 |                                                 | `@provide()` 6.47 µs, `@provideSingleton()` 5.38 µs, plus a `z.string()` param 5.66 µs |

Five statements in the RFC need correcting:

| RFC                                                                                 | Found                                                                                                                                                                 |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Under the legacy setting a mistyped handler compiles                                | It fails with TS1241 there too, so the compiler checks a mixed project                                                                                                |
| Shared services: `{ provide: UserService, useValue: v4Container.get(UserService) }` | Does not compile if `UserService` has constructor parameters (TS2322; `inject()`: TS2345). The v4 container also does not exist yet when `createApp()` runs at import |
| "A v4 `AppExpress` application is such a listener"                                  | It has no public way to give its listener without listening. Item 3 has to add one                                                                                    |
| The tool cannot know a parameter is a number                                        | `id: number` says so, and v4 converts it in a `tsc` build                                                                                                             |
| Risks: "the new default scope changes behaviour"                                    | Superseded on 2026-12-14: `@provide()` is per request in both. What remains is [scope](#scope-the-risks-item)                                                         |

## 1. How the rewrite works

**Recommendation: the TypeScript compiler API to read, text edits to write.**

| Option                         | For                                                                                    | Against                                                                                                                       |
| ------------------------------ | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| **Compiler API + text edits**  | Types and imports are resolved. Bytes outside an edit cannot change. No new dependency | We write the edit list (small: sort, reject overlaps, splice)                                                                 |
| ts-morph 29                    | Friendlier API                                                                         | 15.4 MB unpacked with `@ts-morph/common`, which bundles its own compiler: a new runtime dependency                            |
| Text scanners (`v5-wiring.ts`) | Already here; right for adding one name to one array                                   | No types, no scopes. It answers "unreadable" to `createApp<Env>([A])`, and to a file with a quote inside a regular expression |

**Is `typescript` a dependency?** Only for development (5.2.2). At run time `ts-node`, which the CLI depends on, needs it as a peer. So `upgrade` loads the project's own copy (the v4 template pins 5.9.3), then the CLI's. TypeScript 7 is npm's latest, and its main entry has no compiler API (`createSourceFile` is absent in 7.1.2). Then `upgrade` stops with exit code 2: _"TypeScript 7 has no compiler API for tools. Fix: npm i -D typescript@5.9.3, upgrade, then move back."_

**Steps**

1. **Read** the program from `tsconfig.json`, tests included.
2. **Recognise** v4 names by where they are imported from, not by spelling: `Get as HttpGet` is found, another library's `@controller` is not.
3. **Group** classes into slices: a module, its controllers and handlers, and every provider, guard and interceptor they inject.
4. **Plan** the edits. Every ExpressoTS decorator, argument and parameter must match a known shape. One that does not blocks its slice.
5. **Settle.** A slice waits if a waiting slice shares one of its classes or event classes, or has a route that one of its own would catch first, or if v5 would give a request two moving routes share to another one than v4 does. Repeat until nothing changes; every round blocks something, so it ends.
6. **Prove in memory.** Parse the new text, then type-check the whole program. A new error blocks that slice, and step 5 runs again.
7. **Write** (`--write` only): each file to a temporary file, then renamed. Then run `expressots check`; if it fails, put every original back and report its EXP code.

| Concern             | Rule                                                                                                                                                                                                                  |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Half-rewritten file | Files are written only after the whole plan type-checks. v4 and v5 decorators never mix in one class                                                                                                                  |
| Killed mid-write    | Several renames are not atomic together. So `--write` refuses if git has uncommitted changes in a file it would touch, or there is no git: `git restore .` undoes it, and only the new `src/env.ts` is left to delete |
| Formatting          | New text takes the file's quotes, indent and line endings. No printer runs over the file. If the project has a `format` script, the report suggests it                                                                |
| Comments            | Untouched outside edits. One inside an edited range moves above the new code, or stays on the line as `/* */` if code stands before it                                                                                |
| Several on one line | An edit takes a whole line only if nothing else stands on it. Where two edits still meet, `unknown-code` names the file and the fix (run the formatter on it), its modules stay, and nothing of the file is written   |
| Method bodies       | Never edited. Destructuring keeps the old names: `@param("id") userId` becomes `{ params: { id: userId } }`                                                                                                           |
| Project code        | The dry run executes none of it, and reads `expressots.config.ts` as text. `--write` runs `check` before and after, which loads the app but opens no port                                                             |

## 2. Command shape

```
expressots upgrade [modules..]     dry run: what would change, what would not, and why
  --write                          change the files
  --without <names>                accept losing middleware, e.g. helmet,cors,rate-limit
  --json                           print one JSON object and nothing else
```

| Question                          | Recommendation                                                                                                                                                                                                          | Reason                                                     |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Dry by default?                   | Yes                                                                                                                                                                                                                     | Security: nothing changes unasked                          |
| A diff option?                    | No option: the dry run always shows the diff of what is ready (`changes` in the JSON)                                                                                                                                   | Tokens: one concept less                                   |
| Granularity                       | Per module, as slices. Never per file: a use case cannot be v5 while a v4 controller injects it                                                                                                                         | A file on its own gives an application that does not start |
| Idempotent?                       | Yes. A class importing from `core/next` is done; only v4 code is read. A second run changes nothing                                                                                                                     | The workflow is a loop: run, fix a finding, run again      |
| Exit codes                        | `0` nothing is left by hand · `1` something is blocked · `2` could not run (no config, a source that does not parse, a name `--without` does not know, core older than 4.6, uncommitted changes, `check` already fails) | CI and agents can branch on it                             |
| Override for uncommitted changes? | No. The message says to commit first                                                                                                                                                                                    | Security: it would remove the undo                         |

```
$ npx expressots upgrade
Dry run. 2 of 3 modules can move to v5; nothing was changed.

  ready    UserModule     6 files, 4 routes
  ready    AuditModule    3 files, 1 route
  blocked  FileModule     1 finding

BLOCKED  src/file/file.controller.ts:18  express-response
  FileController.download takes @response(). A v5 handler returns its response.
  Fix: return the value, or new Response(body, { status, headers }). Then run upgrade again.

CHANGED  src/user/user.controller.ts:31  string-html
  GET /api/users/:id/name returns a string. v4 sends it as text/html, v5 as text/plain.

PATCH /api/users/:id keeps v4's empty 204: `status: 204` is written. Delete it to send the value.

Next: expressots upgrade --write
```

`--json` carries the same facts, with no decoration and no source text:

```json
{
  "version": 1,
  "mode": "dry-run",
  "ok": false,
  "modules": [
    {
      "name": "UserModule",
      "status": "ready",
      "files": ["src/user/user.module.ts"]
    },
    {
      "name": "FileModule",
      "status": "blocked",
      "files": ["src/file/file.module.ts"]
    }
  ],
  "findings": [
    {
      "level": "blocked",
      "rule": "express-response",
      "module": "FileModule",
      "file": "src/file/file.controller.ts",
      "line": 18,
      "message": "FileController.download takes @response(). A v5 handler returns its response.",
      "fix": "Return the value. For a status, use @Http(n) or throw new AppError(message, status). Then run upgrade again."
    }
  ],
  "next": ["expressots upgrade --write"]
}
```

- `changes` holds what the ready modules become, by file: `{ "file", "edits": [{ "line", "old", "new" }] }`, in whole lines at their v4 numbers. `old` is empty where lines are only added.
- `unfinished` on a ready module lists the files that hold code of both versions. While another module stays, that is the application class's file; once all are ready there is none. A change with `created` is a new file, and `written` lists the files `--write` changed.
- `notes` holds facts that ask for nothing: which routes got `status: 204`, and which file still uses a package only v4 needed.
- `waitsFor` on a finding names the blocked module this one waits for (`shared-class`, `shadowed-route`). One type error can hold back twenty modules, each with a finding, so the text prints the first cause once and `WAITING  for X: A, B, C`; the JSON has them all. Findings that say the same of several files are one in the text.
- With `--write`, exit code `1` can come with files written: the ready modules moved, and something is still blocked. With `2`, no file has changed.
- A module's `status` is `ready`, `written`, `blocked` or `v5`.
- A finding has one of two levels. `blocked`: the module stays on v4. `changed`: rewritten, and a caller may notice.
- A failure to run is `{ "ok": false, "error": { "name": "UpgradeError", "message", "fix" } }`, as `check --json` does.

## 3. Every rewrite and every report

Sources: **T** `templates/application`, **E** `templates/application-with-events`, **G** what v4's `expressots g` writes, **X** `examples/`. v4's template injects nothing and guards nothing, so those rows use G and X.

### Rewritten: the RFC's list

**Routes and bodies (T).** `Post` defaults to 201 in v4 and 200 in v5, so the status is written out.

```ts
// before
@Post("/echo")
echo(@validatedBody(EchoSchema) payload: Echo) {
    return { message: payload.message };
}
// after
@POST("/echo", { body: EchoSchema, status: StatusCode.Created })
echo({ body: payload }: { body: Echo }) {
    return { message: payload.message };
}
```

| v4                                                                 | v5                                                                                                                                         |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `@Post` with no `@Http`                                            | `status: StatusCode.Created`, which holds for a string and for nothing too                                                                 |
| `@Put`, `@Patch`, `@Delete` with no `@Http`, returning nothing     | nothing to add: 204 in both                                                                                                                |
| The same, returning a value                                        | `status: 204`, so v4's empty answer stays. `notes` names the route: deleting it sends the value                                            |
| `@Http(n)`                                                         | `status: n`, also for 204, where v5 drops what is returned as v4 did, also behind `void`. Left out for 200 if something is always returned |
| `@validatedQuery(S)`, `@validatedParam(S)`, `@validatedHeaders(S)` | `query: S`, `params: S`, `headers: S`                                                                                                      |
| `@query("page")`, `@headers("user-agent")`, `@cookies("sid")`      | `query: z.object({ page: z.string().optional() })`; `{ headers: { "user-agent": ua } }`; `{ cookies: { sid } }`                            |

**Injection (G, X).** The RFC names constructor parameters. v4's own generator writes property injection, so both are covered.

```ts
// before
@inject(CreateUserUseCase) private createUserUseCase: CreateUserUseCase;      // G
constructor(@inject(UserRepository) private readonly users: UserRepository) {} // X
// after
private createUserUseCase = inject(CreateUserUseCase);
private readonly users = inject(UserRepository);
```

- The new fields come first, so later initialisers can read them. An empty constructor goes; one with statements stays, without its parameters, if the statements reach them only through `this`. Otherwise, and with `super(...)` taking arguments, the slice is blocked.
- `@optional()` becomes `inject(X, { optional: true })`. `@inject(Logger)` becomes `new Logger()`, as template E writes it: nothing provides v4's `Logger` in v5.

**Path parameters (G).**

```ts
// before
@Delete("/:id")
execute(@param("id") id: string) { ... }
// after
@DELETE("/:id", { params: z.object({ id: z.string() }) })
execute({ params: { id } }: { params: { id: string } }) { ... }
```

- `id: number` becomes `z.coerce.number()`, and `id: boolean` a transform with v4's rule (`"true"` or `"1"`; `z.coerce.boolean()` makes `"false"` true). Finding `param-type`: `/abc` was `NaN` and is now 400. On `@Post` v4 never converts, so there it blocks.
- A `string` gets the same finding only if the body calls `Number(id)` or `parseInt(id)`: _"Declare it `z.coerce.number()` to answer 400 before the handler."_
- A project without zod gets no schema: `{ params: { id } }: { params: Record<string, string> }`. No dependency is added.

**Guards and the principal (X; the parameter is from another example).**

```ts
// before
@controller("/admin")
@RequireAuthentication()
export class AdminController {
    @Get("/dashboard")
    @RequireRoles("admin")
    dashboard(@principal() user: Principal) { ... }
}
// after
@controller("/admin", { guards: [requireAuth()] })
export class AdminController {
    @GET("/dashboard", { guards: [requireRoles("admin")] })
    dashboard({ principal: user }: { principal: Principal }) { ... }
}
```

- `RequireRoles` means "any of these" in both. `@UseGuards(A, B)` becomes `guards: [A, B]`, ordered by v4's `priority`.
- v4 sorts the guards of a controller and of its route together by priority. The number of a class's own `@Guard()` counts, 100 where it names none, and wins over a `priority` field and over what the constructor does; an accessor, a method that sets it later, `Object.defineProperty(this, …)` or a freeze beats it. Without an own `@Guard()` the field counts, a base class's too. Declared without a value and never written, `priority: number;` is `undefined`, which v4 sorts as 100. `@RequireAuthentication()`, `@RequireRoles()`, `RequireAuth()`, `RequireRole()` and `combineGuards()` always count as 100.
- The number is not known where the class or a base class writes `priority` in code, writes a key of `this` that may be it (`this[key] =`, `Object.assign(this, options)`), has a decorator on the `priority` field, or gives `this` to other code while the object is made (`register(this)` in the constructor or in a method it calls). The type of a key decides: `string` may be `priority`, `const key = "name"` is not. A decorator on the field may put an accessor there, so it beats `@Guard()` as well; only `@inject()` does not. Where another guard is on the route, `unknown-code` then blocks and names the line. A single guard needs no order, so nothing is said. Reading, comparing, copying or binding (`this.m.bind(this)`) sets nothing. Not followed, and not told: a method that hands out `this` later, code outside the class that writes its `priority`, and a class decorator of the project.
- v5 asks the controller's guards before the route's. Where v4 asked a guard of the route first, a class or v4's own, `guard-status` names both: the same callers get in, but the controller's guard now also runs for callers the route's refuses, and the other way round not any more. The fix moves the controller's guard to every one of its routes, where v4's order is kept. A route left without it is open, so the text says to look at each. Leaving it on the controller as well changes nothing: v5 runs a repeated guard once, at the controller.
- A handler that reads the principal on a route with no guard of its own repeats the controller's there, which types it. `createApp()` runs a repeated built-in guard once.
- `await user.isInRole("x")` still works. `isAuthenticated()` and `isResourceOwner()` do not exist in v5: `no-v5-form`, except for `isAuthenticated()` in a guard, below.
- In a guard's `canActivate`, `await context.principal.isAuthenticated()` becomes `context.principal !== undefined`, with a `!` before it `=== undefined`, and in an `if` or before a `?` `context.principal` alone. So do a destructured or renamed `principal`, and a call that is returned without `await`. It stays `no-v5-form` where v5 could let in another caller or fail:
  - v4's method asks more than whether there is a caller, as in `id !== "" && !isLocked`, or `upgrade` cannot follow `getUser()` to the object or class whose method it is. The finding quotes the code and says where the question goes: into `getUser()` and `authenticate()`;
  - the promise is not awaited (`if (!principal.isAuthenticated())`): in v4 it counts as yes for everybody;
  - the guard reads the principal where an anonymous caller gets to, since there is none in v5;
  - the guard lets anonymous callers in and `getUser()` can return `null`, for which v4 refuses.
- A custom guard class is rewritten if it reads only `principal` and `route.params`: `canActivate` becomes `check`, `GuardResult.allow()` becomes `true`, and it gains a `name`. The same holds for an interceptor that returns what one `next.handle()` gives, below.
- Finding `guard-status`: an anonymous caller refused at a role guard got 403 from 4.x, or from a guard of the project's own also with `@expressots/compat` 5, and gets 401. v4 runs stacked decorators from the lowest up, so this holds also under a `@RequireAuthentication()` written above the role guard. It also names the guard classes v4 ran before the one that asks for a caller: v5 asks first, so they no longer see an anonymous one.

Found while building it. They were checked by sending the same requests to both versions:

- v4 has a principal for an anonymous caller; v5 has `undefined`. A rewritten guard that reads it starts with `if (!context.principal) return false;`, unless it asks `isAuthenticated()` itself.
- v4 drops what an interceptor returns, and `next.handle()` gives it nothing; v5 sends what the interceptor returns. So one that returns anything but the value of `next.handle()`, or changes that value, is blocked.
- v4 never gives an interceptor the handler's error, and drops what it throws once the handler has answered; v5 does neither. With a handler that answers 409, `catch { return; }` answers 204 in v5, a `catch` that throws another error answers that one, and one that calls `next.handle()` again runs the handler twice. So these are blocked (`express-interceptor`):
  - a `catch` around `next.handle()` that does not throw the same error again on every path, or calls `next.handle()` again;
  - a `return`, `throw`, `break` or `continue` that leaves a `finally` block, and a `throw` after `next.handle()`;
  - more than one `next.handle()`: v4 sends the first answer, v5 the one that is returned.
- A `catch` that throws the same error again is `changed`: the answer is the same, but its code now runs for the handler's errors. A `try` that cannot get the handler's error, such as one without `next.handle()` or with `return next.handle()` and no `await`, is not named.
- Not seen: a call after `next.handle()` that fails by itself, such as an awaited save, and a helper that changes the value it is given. v4 drops the first and has sent the answer before the second.
- v4 sorts the controller's and the route's interceptors together by priority; v5 runs the controller's outside. Where that differs, it is blocked.
- v4 runs interceptors before the guards, v5 after them. So on a route with both, on it or on its controller, an interceptor no longer sees the callers a guard refuses. That is `changed` (`express-interceptor`), told once for the same interceptors, with their routes in a list; it also says so where an interceptor refuses by a `throw` of its own, since the guard now answers first. The fix is a middleware, which v5 runs before the guards.
- Not named, as it holds for every route with an interceptor: v5 also checks `body`, `query` and `params` before the interceptors, so they miss the callers who get 400.
- v4 always counts a `priority` field of the interceptor's class. It counts `@Interceptor({ priority })` always in 5.0, where `package.json` has `@expressots/compat` under core's name. In 4.x it counts it only where the project calls `setupInterceptorsForExpress()`, and there only for a class that the container has bound (`@provide()` and its kin, or `@injectable()` and listed in `customInterceptors`), unless `autoDiscover` is off. `upgrade` follows the call through aliases, namespace imports and helpers in any file but a test. Where the code does not say whether it runs, or which classes it is given, and the order depends on it, `express-interceptor` blocks and gives both orders.
- `@query("page") page: string` can be missing in v4 whatever the type says. Its v5 type says so, and a handler that does not allow for it is `type-error`.
- A query value sent twice (`?a=1&a=2`) reached v4's handler as an array, and answers 400 in v5: `param-type`, once for each controller.

**Providers and modules (G).**

| v4                                                                   | v5                                                                                              |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `@provide(CreateUserUseCase)`                                        | `@provideSingleton()` if provably stateless, else `@provide()` ([scope](#scope-the-risks-item)) |
| `@provideSingleton(X)`, `@provideTransient(X)`                       | `@provideSingleton()`, `@provideTransient()`                                                    |
| `@provide(IUserRepository)` on `UserRepository`, both classes        | `@provide(IUserRepository)`: the argument stays, since it is a different token                  |
| `const UserModule: ContainerModule = CreateModule([UserController])` | `const UserModule = createModule([UserController])`                                             |
| A `@provide` class listed in `CreateModule` beside the controllers   | Stays listed: v5 accepts it, and runs its `bootstrap()` even if nothing injects it              |

**Events and life cycle (E, X).**

```ts
// before
@provide(WelcomeEmailHandler)
@OnEvent(UserCreatedEvent, { priority: 10 })
export class WelcomeEmailHandler implements IEventHandler<UserCreatedEvent> {
// after
@onEvent(UserCreatedEvent, { priority: 10 })
export class WelcomeEmailHandler implements EventHandler<UserCreatedEvent> {
```

- `@provide()` goes, or `createApp()` stops with EXP1008. The handler is added to its module if v4 only imported it.
- If any handler of the event has a priority, the others get v4's default written out: `{ priority: 100 }`. v4 also sorts `0` as 100, so `0` becomes 100.
- `implements IBootstrap, IShutdown` becomes `implements Bootstrap, Shutdown`. Methods stay. A class with these methods that nothing injects is added to its module, or v5 would never make it. Finding `shutdown-signal` if `shutdown(signal)` reads its argument: v5 passes none.

**The application (T).** The RFC reports hooks with custom code, so hooks without any are rewritten.

```ts
// before: src/app.ts
export class App extends AppExpress {
  private readonly container: AppContainer = this.configContainer([
    CreateModule([AppController]),
  ]);
  globalConfiguration(): void {
    this.setGlobalRoutePrefix("/api");
  }
  async configureServices(): Promise<void> {
    this.Middleware.setErrorHandler({ problemJson: true });
  }
}
// after: src/app.ts
export const app = createApp([createModule([AppController])], {
  prefix: "/api",
});
```

```ts
// after: src/main.ts (before: loadEnvSync(); void bootstrap(App);)
import "./env"; // loads .env before app.ts builds the application

import { serve } from "@expressots/micro/node";
import { app } from "./app";

void serve(app, { port: Number(process.env.PORT ?? 3000) });
```

- `src/env.ts` holds v4's `loadEnvSync()` call. It must be the first import: `createApp()` runs when `app.ts` is imported, and a provider that reads `process.env` would get `undefined` (checked).
- Body parsing goes, since v5 parses on demand. Its `limit` becomes `maxBodySize`: v5's default is 1 MiB, the `api` preset's is 10 MB, and `parse()` alone reads 100 KB in v4, which is written out. An application that never calls `parse()` reads no body in v4: finding `body-parsing`. Compression and request logging go with finding `middleware-dropped`.
- `this.setTrustProxy(value)` becomes `trustProxy: value` of `serve()` only where that is certain without following values through the program. It is the only use of the name in the project, and a plain statement directly in `globalConfiguration()` or `configureServices()` of the application, after nothing that can return, throw, wait or call the project's code. The value is fixed in the source: a number, `false`, a list of string literals in place, or a `const` whose own initializer is such a number or `false` (it is written out).
- A value that reads `process.env`, or anything else at run time, blocks. v4 reads it in the hook, v5 in `serve()`, after the providers are built, and the ways in which a variable can change in between cannot all be listed. The finding gives the way through: a fixed value in the call, one that is safe everywhere the application runs, and `false` if the places differ or in doubt, then `upgrade`, and once no module is left on v4 the expression in `trustProxy` of `serve()`, by hand, with the variable at its final value before that runs.
- All else is one finding, `trust-proxy`, listed first: dropped without a word, a rate limit would count all clients as one. It names every use and says that the last call v4 runs counts, and what to write. It suggests no value: earlier designs that followed values through the program trusted more than v4 in cases they missed.
- Express's own `app.set("trust proxy", …)` is never turned into it. The two differ where an entry of `X-Forwarded-For` has a port or is no address, and where there are fewer entries than proxies. In `App` it is `trust-proxy` too, elsewhere a `changed` finding. The step says to take its line out once `setTrustProxy()` has the value: a call beside it stays blocked.
- Finding `error-shape`, always: without `problemJson: true` errors (in 5.0, refused requests) become problem documents, and with it those lose the members `code` and `error` that v4 adds.
- `security()` and the presets allow the websites that `@expressots/compat` 5 allows: none until the code names one, so no `cors()` is written, and all with `relaxed` and `development`. `test/upgrade/presets.spec.ts` compares upgrade's table of presets with compat's own. Without the `cors` package installed v4 sends no CORS header, and `cors()` is left out.
- v4's starters have the same `src/env.ts`, so it stays as it is. The empty line after the import keeps it first under "Organize Imports" of an editor (checked). An import without names below that of `app.ts` blocks: it would run after `createApp()`.
- `check` of v5 does not run `main.ts`, so `--write` loads `src/env.ts` before it.
- Files that name the class, as tests do, name `app` instead.
- v4's authenticator class stays in its file, named by a `changed` finding. Once it is deleted, a second `--write` takes the packages and settings only it needed.
- With an authenticator, `createApp()` gets `guards: [requireAuth()]` and each route v4 left open gets `public: true`. Behaviour stays the same, and a route added later is denied by default ([question 6](#7-decisions)).

### Reported: the RFC's list

Each message is preceded by its place, and each fix ends with "Then run upgrade again."

| Rule                                   | Level   | Message                                                                                                                                                                                                                                                                                                                                                                 | Fix                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `express-response`                     | blocked | `FileController.download` takes `@response()` (or `@next()`, or an Express `@request()`). A v5 handler returns its response.                                                                                                                                                                                                                                            | Return the value. Where the handler sets a header, a file name, a cookie or a redirect: the `new Response(body, { status, headers })` that keeps them, written out. v4 sends that as `{}`, so it comes last. For `@next()`, throw the error.                                                                                                                                                |
| `express-middleware`                   | blocked | `configureServices()` applies the preset "api": rate limit (100 a minute). upgrade does not replace it, so upgraded routes would answer without it.                                                                                                                                                                                                                     | To accept that, add `--without rate-limit`. Once upgraded, put `rateLimit()` on single routes such as sign-in (set `trustProxy` behind any proxy).                                                                                                                                                                                                                                          |
| `express-middleware` (route)           | blocked | `@Get("/", audit)` runs the Express middleware `audit`.                                                                                                                                                                                                                                                                                                                 | Write it as an interceptor, or as micro middleware in the route's `middleware`.                                                                                                                                                                                                                                                                                                             |
| `express-guard`, `express-interceptor` | blocked | `ApiKeyGuard.canActivate` reads `context.request.header()`, from Express. v5 gives a Fetch `Request`.                                                                                                                                                                                                                                                                   | Write a v5 guard: `{ name, check(context) }`, reading `context.request.headers.get("x-api-key")`.                                                                                                                                                                                                                                                                                           |
| `app-hook`                             | blocked | `App.postServerInitialization()` has code of its own, and v5 has no such hook.                                                                                                                                                                                                                                                                                          | Move it to `bootstrap()` of a `@provideSingleton()` class listed in a module (v4 runs `IBootstrap` too). `serverShutdown()`: `shutdown()`.                                                                                                                                                                                                                                                  |
| `trust-proxy`                          | blocked | upgrade moves setTrustProxy() into serve(app, { trustProxy: … }) in src/main.ts only where it is certain which value v4 uses, and here it is not. The setting is named at src/app.ts:15 `if (process.env.PROXY) this.setTrustProxy(1);`. It is no plain statement directly in globalConfiguration() or configureServices() of App. v4 counts the last call that runs. … | Do this first, before the other steps. Leave one setTrustProxy in the whole project: the plain statement this.setTrustProxy(\<value>), the first of globalConfiguration() or configureServices() of App. \<value> has to be what v4 ends up with: where it ran no call, that is Express's own "trust proxy" if the application sets it, and else false. … upgrade then moves the statement. |
| `controller-state`                     | changed | `CartController` keeps data in `items`. v4 made a controller per request; v5 makes one per application and freezes it.                                                                                                                                                                                                                                                  | Kept as v4 had it, with `@controller("/cart", { scope: "request" })`. Move the data to a provider and remove `scope`.                                                                                                                                                                                                                                                                       |

- Middleware that is not a statement of its own (behind an `if`, in a loop, by a function that is handed `this`) is `express-middleware` too, never `app-hook`: `bootstrap()` of a provider has no `this.Middleware`, so the check would be lost.
- The middleware of a package counts as possible authentication, unless the package is in `OPEN_PACKAGES` (`names.ts`), which ask nobody who they are: its code is not read, and a neutral name says nothing. So no route behind it is written `public: true`, and without an `Authenticator` they stay on v4.
- v4 skips the rate limit, `session()` and `headers: "lusca"` where their package is missing. Neither installed nor named in a `package.json` from the project up, it is `changed`: nothing is lost. Named and not installed, it blocks, since an installation elsewhere may have it.
- An `app-hook`, a blocked `express-middleware` or a `trust-proxy` in `App` blocks every module, since it applies to every route. The rest block their own slice.
- `controller-state` is rewritten rather than only reported: `scope: "request"` is v4's lifetime. It applies to any field that is not `inject()` or a `readonly` primitive, **because freezing does not cover arrays and maps**: they would pass one caller's data to the next without an error.

### Reported: found while designing

| Rule               | Level   | Message                                                                                                                                                | Fix                                                                                                                                                                                                                                                                                                                                     |
| ------------------ | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth-provider`    | blocked | Guards need an authenticator, and `JwtAuthProvider.getUser()` reads Express's `req`.                                                                   | Write an `Authenticator`: return `{ details, roles }`, or `undefined` for an anonymous caller and for every caller whom `isAuthenticated()` answered no for. `upgrade` passes it to `createApp()`.                                                                                                                                      |
| `unvalidated-body` | blocked | `@body() dto: Credentials` is not checked. In v5 a body without a schema is `unknown`.                                                                 | Use `@validatedBody(CredentialsSchema)`. A schema that fits: `z.object({ email: z.string(), password: z.string() })`.                                                                                                                                                                                                                   |
| `class-schema`     | blocked | `CreateUserDTO` has rules of class-validator, which is not a Standard Schema.                                                                          | Write it as a zod or valibot schema, `.nullish()` for `@IsOptional()`. Where only a type names the class, whether v4 applies it: `addValidation()` and emitted types.                                                                                                                                                                   |
| `empty-get`        | blocked | `GET /api/users/:id` can return `undefined` or `null`. v4 answers 404, v5 204 or 200.                                                                  | `throw new AppError("No such user", StatusCode.NotFound)`. Not reported where the handler answers through `@response()`.                                                                                                                                                                                                                |
| `body-parsing`     | changed | v4 is not told to read JSON bodies, so a route that takes one refuses them. v5 reads them.                                                             | Nothing, if they should be read.                                                                                                                                                                                                                                                                                                        |
| `env-order`        | changed | `const IS_STRICT = process.env.STRICT !== "no"` ran before `loadEnvSync()`, and will run after.                                                        |
| `string-html`      | changed | `GET /api/hello` returns a string. v4 sends it as `text/html`, v5 as `text/plain`. Bytes keep their type, and go in chunks without a `Content-Length`. | If it is HTML, `return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } })`.                                                                                                                                                                                                                                |
| `string-token`     | blocked | `@inject("IPermissionService")`: v5 has no string tokens.                                                                                              | A class as the token. For a token v4 binds itself (`IPermissionService`, `ISecurityContext`, …) what replaces it in v5: no class of the project can take its place.                                                                                                                                                                     |
| `event-options`    | blocked | `@OnEvent(E, { retry: 3 })`: v5 has only `priority`. Also `@When`, `@OnEvents`, `emitAndWait`, `emitMany`.                                             | Retry inside `handle()` or use a queue; test the condition in `handle()`; one `@onEvent` per event; `await emit()`.                                                                                                                                                                                                                     |
| `no-v5-form`       | blocked | `@Version("1")` has no v5 form.                                                                                                                        | By name, from a table: `@Version`: put `/v1` in the path. `@RequireOwnership`: check in the service. `@Render`: keep on v4. `@FileUpload`: the same, and how v5 takes an upload.                                                                                                                                                        |
| `shared-class`     | blocked | `UserRepository` is also used by `FileModule`, which stays on v4.                                                                                      | Clear `FileModule`'s findings first. With v4's authenticator: give that a copy of the class.                                                                                                                                                                                                                                            |
| `shadowed-route`   | blocked | `GET /api/users/:id` would also catch `GET /api/users/export`, still on v4. Or the other way round.                                                    | Upgrade both modules together.                                                                                                                                                                                                                                                                                                          |
| `mixed-state`      | changed | Some modules stay on v4, so two applications answer on one port.                                                                                       | Run `upgrade --write` again as modules become ready.                                                                                                                                                                                                                                                                                    |
| `v4-test`          | changed | `test/app.spec.ts` calls `createTestApp(App)`.                                                                                                         | See [question 5](#7-decisions). Where tests pass `env`: set it at the top of `jest.config.ts`, as `templates/starter` does, since `app.ts` builds the v5 application on import; every worker and both halves see it (checked). In a `setupFiles` file only where the config is JSON or Vitest's. Silent once these name every variable. |
| `type-error`       | blocked | The upgraded code does not compile: TS2345, with its text.                                                                                             | The compiler's message, at the v4 line it came from. Where no module is to blame, whose line it is: `main.ts`, the v5 application, or code that needs v4's empty class. An older `@expressots/micro` is named before the proof.                                                                                                         |
| `unknown-code`     | blocked | `upgrade` does not know this use of `CreateModule`.                                                                                                    | The v5 form it expected, and a link to the migration page.                                                                                                                                                                                                                                                                              |

- **v4's authenticator shares a class** (a token reader, say): v4's stays as long as one module does, so waiting for the others contradicted "keep this controller on v4" of `@FileUpload` and held back 11 of 16 modules in a trial. A copy for the authenticator is valid v4 and needs nobody else. The finding warns where the class keeps data both versions must see, such as revoked tokens.
- **An upload in v5 is read from `body`**, not `request.formData()`: `createApp()` reads the body of every POST before the handler, so `formData()` answers 500 on a standard `Request`. `maxBodySize` on the route covers the whole form.
- **`setErrorHandler()` with exception filters or a handler of its own** (`express-middleware`): throw `AppError`, as for `@Catch`. A proxy cannot do it.
- **`shadowed-route` also compares the routes that move with each other**, across modules and within one. See [which route answers](#which-route-answers).
- **`unknown-code` for every decorator of the project on a route**, on its controller, or on what a guard or an interceptor runs. v5 gives those methods other arguments, so `if (args[0] === "secret") throw …` would never match again. This also stops decorators that do no harm, such as one that measures time: whether one reads its arguments cannot be proved in general, and one that only composes v4's own has to be written out anyway.
- **`auth-provider` is never rewritten, for security.** v4's provider returns an anonymous principal for a caller without a token (example 02 does). Carried over, v5 would take that for a signed-in caller, and every guard would open.
- **Most fixes are valid v4**: a schema, a thrown `AppError`, no `@response()`, `IBootstrap`. The user makes them with the old tests still passing, and the upgrade itself stays mechanical.
- **A controller no module lists** (`unlisted-controller`, blocked) is left alone. v4 either stops on it (EXP4002) or does not serve it, and upgrading must not open a route.

### Which route answers

Checked by sending requests to both, and in the code of both routers. Neither prefers a literal path to a parameter: the first route that matches answers.

| Order           | v4                                                                                       | v5                              |
| --------------- | ---------------------------------------------------------------------------------------- | ------------------------------- |
| Of controllers  | The one whose file is **loaded last** comes first. The lists of the modules do not count | As listed, module by module     |
| In a controller | As written                                                                               | As written                      |
| The same route  | The first of that order answers, the other never does                                    | `createApp()` stops: EXP1009    |
| One it covers   | `/users/me` after `/users/:id`: never answers                                            | `createApp()` stops: EXP1009    |
| `id: number`    | Does not choose the route: `/latest` reaches `/:id` as `NaN`                             | Does not either: it answers 400 |

- `upgrade` follows the imports from the entry point as Node loads them, once with the imports only decorator metadata needs (`tsc`) and once without (`tsx`). If the two differ, or a file is loaded by `import()`, the order is not known and an overlap blocks.
- Two routes that share only some requests block only where the winner differs. The fix is the order of the list: v4 does not read it, so its answers stay, and v5 then has v4's winner. A test makes each fix word for word.
- **A route v4 never reaches blocks, and `upgrade` never reorders it.** Another one answers the same requests, or takes them all, as `/users/:id` does with `/users/me`. An upgrade must not open a route that never answered, whose guards nobody has tried. The finding names both; the fix is to delete the hidden one, or to put it first in one controller and look at its guards.
- A module that is on v5 already answers before v4 today, and goes on doing so, since the modules that move are listed after it. Only a route that one of the served routes hides completely blocks there.

### What kept callers out

The places where v4 can refuse someone that v5 would let in without a word:

- **Middleware.** It counts as authentication by its name, its package, or its code: 401 or 403 in it, as a number, a `StatusCode` or an error, up to two calls deep in the project. A CSRF check that answers 403 counts too, which costs a line in the report and opens nothing. A function of the project that can end a request without passing it on counts as well, whatever it answers: it has a way through without `next()` (`answers-itself.ts`), it calls code of the project that throws and does not catch it (`throws.ts`), or it sends the response, even if it calls `next()` too (`sends.ts`). All three follow the project's functions, classes and what implements an interface, as deep as they go (`callees.ts`). What of the project cannot be read counts as able to refuse, such as an element of a list. A router is what the project gives it. Not followed: what a package does, except `verify()` and `assert()`, which throw, and methods of a value typed `any`. A second trial had a 404, a 302 and a 402 that kept callers out. The price is ordinary middleware held back, which the README lists. With `--without`, `middleware-dropped` lists by method and path the routes that lose it, whether or not it is recognised, and those that are open to anyone.
- **No `Authenticator`.** Accepting the loss of such middleware does not open its routes: `auth-provider` blocks their module until something stands in its place, so `--write` ends with 1 and the module stays on v4. Refusing was chosen over writing and then exiting with 1, because a file that is written gets deployed. A route that is meant for everyone gets out by taking the middleware off its path in v4, where its tests see it.
- **Who the caller is.** v4 asks `principal.isAuthenticated()` and `isInRole()`; v5 signs in whom the `Authenticator` returns, and compares `roles`. One that is more than a look at the id, or in a list, is quoted in `auth-provider`, with the routes it decides about. Where `isAuthenticated()` only looks at who the caller is, `auth-provider` says once that `authenticate()` returns `undefined` for whom it refused: in the fix while there is no `Authenticator`, then as `changed` until the guarded routes are written. `permissionHierarchy` is named too. Where v4 had several ways to sign in, one `Authenticator` knows them all, and `middleware-dropped` lists the routes that callers of another kind reach: those that move, all that `createApp()` has already (`v5-routes.ts`, since modules written by hand look like moved ones), and those that have to be written by hand. What it cannot read it names with its module and file.
- **`getUser()` itself.** v4 calls it on every route, v5 calls `authenticate()` only where a caller is asked for. One that throws or answers through the response is named with the open routes.
- **A base class.** v4 finds guards and interceptors on every class above a controller, and on a method it overrides. The finding lists them, since taking `extends` away takes them too. A cast, a `const` and an object in the code are followed to the class. What is not, such as a mixin or a call, blocks a controller, a guard, an interceptor, an authenticator and a provider; a class of another package blocks the first three. Those of ExpressoTS, JavaScript and Node hold no guard.
- **A helper.** The rewrite follows what a moving class uses, and every statement outside a class that names one, through all files of the project. A v4 name left there blocks, as it does beside the class. A guard or an interceptor put on a class by a call that names none, as `all.forEach(lock)`, blocks every module: following each way to hold a class would never be complete. A guard that returns `any` blocks too: v4 lets in for whatever is truthy and for a `GuardResult` that allows, v5 for `true` alone, so callers v4 let in would be refused without a word (checked).
- **Where to refuse instead.** The route's own `middleware: [...]` comes first in every fix: it runs before the guards, on no other path (checked). `@controller()` has no such option. A path compared in the middleware of `createApp()` has to be in lower case and without its last `/`, since routes match in any case. A fixed part that is percent-encoded matches no route; a parameter does, and is decoded in `ctx.params`.
- **When `.env` is read.** `env-order` names what reads `process.env` while its file is loaded. v4 did that before `loadEnvSync()`. The new order stays: `app.ts` builds the application on import.

### Scope: the Risks item

`@provide()` means "per request" in both versions. What breaks is something v5 makes once per application (`@onEvent`, guards, interceptors, `@provideSingleton()`) that injects such a class: v4 allowed it, v5 stops with EXP1003. v4's generator marks every use case `@provide`, so this is common.

**Recommendation: write `@provideSingleton()` when it cannot make a difference.** A class qualifies if every field is `inject()` of a class that is itself once per application, or a `readonly` primitive; no method assigns to `this`; it has no constructor code and no base class. The v5 template marks such classes the same way, and each request is 1.1 µs faster with two of them (6.47 to 5.38 µs).

Two cases found while building it also keep `@provide()`, since one instance would answer differently: a primitive whose first value is computed (`readonly id = randomUUID()`), and a class that hands `this` to other code, which could set a field.

Every other provider keeps `@provide()` and is listed:

```
CHANGED  src/audit/audit-trail.ts:5  request-scope
  AuditTrail keeps data in `entries`, so it stays one per request, as in v4.
  Fix: if it should live as long as the application, mark it @provideSingleton().

BLOCKED  src/audit/user-created.handler.ts:9  request-scope
  UserCreatedHandler is made once per application but injects AuditTrail, made per request (EXP1003).
  Fix: mark AuditTrail @provideSingleton() if one instance may serve every caller, or pass its data in the event.
```

The same rule blocks:

- a handler, guard or interceptor that keeps data in a field: v4 made a new one each time;
- a `@provide()` class with a `bootstrap()` or `shutdown()`: v5 runs these only on classes made once per application (checked), so the method would silently never run.

## 4. Project files and the mixed state

| File                   | When the first module moves                                                                           | When the last v4 code is gone                                                                                                        |
| ---------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `package.json`         | Adds `@expressots/micro` at core's version. Scripts stay                                              | Removes `@expressots/adapter-express`, `express` and `@types/express`, each only if nothing imports it                               |
| `tsconfig.json`        | Nothing: v5 decorators compile under the v4 template's settings (checked, `isolatedModules` included) | Removes `experimentalDecorators` and `emitDecoratorMetadata` **if every decorator left is from `core/next`**, then type-checks again |
| `expressots.config.ts` | Adds `preview: "v5"`. `scaffoldSchematics` stays, and v5's generators follow it                       | Nothing                                                                                                                              |
| `AGENTS.md`            | Finding `agents-file`: it teaches v4. Fix: take `templates/starter/AGENTS.md`                         | The same                                                                                                                             |

- "The last parameter decorator" is not enough: TypeORM entities and class-validator DTOs need both settings after ExpressoTS stops needing them. If they stay, finding `legacy-decorators` names the class that needs them.
- Only an import, a `require()` or a mock counts as use of the adapter or Express: not a comment, a string or `overrides`. What stays is said in `notes`, with the file and line, and so is a pin under `overrides` that nothing needs any more.
- With core from a tarball, `@expressots/micro` gets the tarball beside it, or what `overrides` pins; if there is none, core's version.
- What `app.ts` declares and only `App` used, such as the options of a rate limit, goes with the class, and its imports too.
- JSON edits are text edits too, so comments and order survive. The command prints `npm install`; it never runs it.

**The mixed state.** One `app.ts` exports both halves. `check` finds `app` in such a file and passes (checked). Tests that import `App` still start the v4 half, so those of a moved route start `app` instead: `v4-test` names them.

```ts
// src/app.ts
export class App extends AppExpress {
  /* as before, listing only the modules still on v4 */
}
export const app = createApp([UserModule], { prefix: "/api" });

// src/main.ts
const v4 = new App();
await serve(app, { port, fallback: await v4.getRequestListener() });
```

| Risk in the mixed state                                   | What `upgrade` does                                                                                                                                                                                                                                                                          |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| v5 answers before Express, so its middleware does not run | `express-middleware` blocks until `--without` accepts it                                                                                                                                                                                                                                     |
| The same, where that middleware looks like authentication | Blocks with a warning. The routes it covered never get `public: true`; what `--without` accepts stays in the report, with its routes                                                                                                                                                         |
| Two containers: a shared provider would exist twice       | `shared-class`: the slices wait for each other; a copy for v4's authenticator                                                                                                                                                                                                                |
| Two event emitters                                        | An event's emitters and handlers count as one slice                                                                                                                                                                                                                                          |
| `trustProxy` of `serve()` is for the v5 half only         | The call in `App` stays while a module does, and `serve()` gets the option as well. `trust-proxy` blocks where `App` has a call and `serve()` another value. Where only `serve()` has `trustProxy`, it is the user's own: it stays, without a finding, and counts for each module that moves |
| `/users/:id` in v5 hides `/users/export` in v4            | `shadowed-route`, in both directions, also for `@All`, `@Head` and `@Version`                                                                                                                                                                                                                |
| `openapi` reads only the v5 half                          | It says so on stderr, with the name of the v4 class. `check` and `inspect` read both: `error.half`, `v4.routes` and `answeredBy`                                                                                                                                                             |
| A guard or authenticator that is application-wide in v4   | It holds for moved routes too, or the slice is blocked                                                                                                                                                                                                                                       |
| `createApp()` with another prefix than v4's               | `unknown-code` blocks                                                                                                                                                                                                                                                                        |

**`check` around `--write`.** It runs on both halves. For the v4 half `main.ts` runs as a check run: `getRequestListener()` wires every v4 module and ends there, before `serve()` opens a port. If either half fails, every file goes back.

### The change to 5.0

Since 5.0, `@expressots/core` is v5, and v4's API is `@expressots/compat`, installed under core's name. That gives a project two states:

| State              | `package.json`                                                                                           | v5's names from         |
| ------------------ | -------------------------------------------------------------------------------------------------------- | ----------------------- |
| Something is v4    | `"@expressots/core": "npm:@expressots/compat@^5.0.0"`, `adapter-express` and `shared` at `^5.0.0`        | `@expressots/core/next` |
| Nothing of v4 left | `"@expressots/core": "^5.0.0"`; `adapter-express`, `shared` and Express go, each only if nothing uses it | `@expressots/core`      |

- **From the first to the second in one run.** `upgrade` writes with `/next` and proves that: the type check and `check` run on the packages that are installed, and those (core 4.6 or compat) have v5's names only there. After the proof it writes the root path as the last texts. If that write fails, or a signal arrives before it, every file is as it was before the run.
- **Then install.** The files import from core 5 while an older one is installed, so nothing compiles before the install. The output says so first. Its command names the package, `npm install "@expressots/core@^5.0.0"`: npm compares versions only, and a plain `npm install` keeps compat 5 in core's place (seen on `templates/application`).
- **A project of the 4.6 preview** has only the last step to do. `check` accepts both paths.
- **`src/env.ts`.** v5 has no `loadEnvSync()`. Where the call is the only thing v4 is needed for, and has no option but `files`, `upgrade` writes the same reading of the files with Node's `parseEnv`. Any other call stays, and v4 with it; `notes` names the line.
- **Custom scopes** block (`no-v5-form`): 5.0 refuses them with EXP4013. The finding has that error's fix. Only files that the entry point loads count, since a finding here holds back the project. `check/custom-scopes.ts` reads them for `check` and `upgrade` alike.
- **CORS.** An application that named no origin gets no `cors()` option for it: 5.0 allows no other website until one is named. `changed` says what to write if a page of another site calls it. `"*"` and `true` in v4's code stay as they are, `cors: true` too.

**A second run** adds what became ready to the existing `createApp()`. The last one removes `App`, the fallback and v4's packages, and leaves what a run in one step leaves.

## 5. Tests

| Layer        | What                                                                                                                                                                                                 |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rules        | Per rule: before, after or finding, and a near miss that must block                                                                                                                                  |
| Safety       | Bytes outside edits are identical. A type error or a failing `check` leaves every file as it was. Comments, CRLF, tabs and single quotes survive                                                     |
| Fixtures     | `templates/application`, `application-with-events`, the output of each v4 generator, and `examples/`. Those needing a database, a queue or Docker are only type-checked                              |
| Round trip   | `tsc` and tests on v4 → `upgrade --write` → `tsc` in both decorator modes → the same tests → a second run with an empty `git diff`                                                                   |
| Same answers | One request list sent to both versions. **Every difference must be named by a `changed` finding, and every `changed` rule must be seen in a fixture**                                                |
| Security     | An open route stays open and listed. No guarded route becomes open. An unlisted controller stays unserved                                                                                            |
| Traps        | `fixtures/traps`: every route its files write, asked by every kind of caller, before and after. **A status that differs without a finding naming its route fails**, so a new trap is only a new file |

**The benchmark's recovery tasks** are v4 projects with one mistake each, so `upgrade` must not hide it:

| Task                            | Expected                                                                           |
| ------------------------------- | ---------------------------------------------------------------------------------- |
| `recover-unbound-dependency`    | `--write` exits 2: `check` fails before anything is written (EXP1001)              |
| `recover-missing-inject`        | The same (EXP1002). The dry run shows the `inject()` it would write, from the type |
| `recover-body-not-parsed`       | Goes away: v5 parses on demand. The hidden check passes                            |
| `recover-validation-skipped`    | `unvalidated-body`                                                                 |
| `recover-controller-not-served` | `unlisted-controller`                                                              |

With each task's solution applied, the upgraded project must pass its hidden check. I also propose an **upgrade** family for the maintainer to run: the same v4 project, migrated by an agent with and without the command. If the command does not save tokens at an equal pass rate, it fails test 3.

## 6. Size and plan

| Package                 | Change                                                                                                                                                                        |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@expressots/cli`       | `src/upgrade/`: about 2,000 lines plus tests (an estimate; `check`, the generator and the wiring are about 1,600 together). Under 100 KB in a `bin/` of 1.9 MB. No dependency |
| `@expressots/core/next` | Nothing: 0 KiB in the Worker bundle, which has about 0.2 KiB left                                                                                                             |

The command loads its code, and `typescript`, only when it runs, so other commands start as fast as now (`--version`: 0.21 s, to be compared in PR 1).

| PR  | Content                                                                                        | Usable after it                       |
| --- | ---------------------------------------------------------------------------------------------- | ------------------------------------- |
| 1   | The command, slices, every blocking rule, text and JSON output. No `--write`                   | A readiness report for any v4 project |
| 2   | The edit engine and its proof; rewrites for injection, providers, modules, events, life cycle  | Dry run shows what is ready           |
| 3   | Rewrites for routes, parameters, status, guards, interceptors                                  | The same                              |
| 4   | `app.ts`, `main.ts`, project files, `--write` with `check` and restore; the same-answers suite | Projects where every module is ready  |
| 5   | The mixed state, and v4's empty 204 written out (the maintainer, 23 December 2026)             | Projects upgraded module by module    |

Each PR carries a changeset, its README and `llms.txt` lines, and its docs page. PR 4 adds a "Migrate to v5" page with one anchor per rule. Separate and small: questions 1 and 5.

## 7. Decisions

The maintainer accepted every recommendation below on 22 December 2026.

1. **Middleware v5 does not have.** 14 of 15 example projects would lose helmet, CORS and a rate limit. The RFC shows `middleware: [cors()]`, but no package exports `cors`.
   **Recommend:** block unless `--without` names each loss, and ship `cors()` and `secureHeaders()` as a separate entry of `@expressots/micro` before `upgrade --write`. Rate limiting stays reported. Without this, almost no project upgrades without a loss.
2. **Before or after item 3?** **Recommend:** before. Projects where every module is ready do not need the fallback, and PR 5 waits for it.
3. **`@provide(X)` to `@provideSingleton()` when provably stateless?** The RFC's list says `@provide()`. **Recommend:** yes. Handlers and guards need it to start, it is 1.1 µs faster per request, and it is what the template teaches.
4. **Parameters.** Amend the RFC so `id: number` becomes `z.coerce.number()`, and keep its `z.string()` schema for strings? **Recommend:** yes to both. The string schema costs about 0.3 µs, and gives the next edit its place.
5. **Tests that call `createTestApp(App)`:** 14 of the 15 examples. **Recommend:** let `createTestApp` in `@expressots/core/testing` take a v5 `app` too, as its own PR. The upgrade then changes one word per test and every assertion stays. Otherwise users rewrite each test by hand, and "tests pass before and after" cannot be shown.
6. **Deny by default in the upgraded app:** add `guards: [requireAuth()]` and mark today's open routes `public: true`? **Recommend:** yes, when there is an authenticator. Answers do not change, open routes become visible in `inspect`, and new routes are closed.
7. **`GET` returning `undefined`:** block, or upgrade with a `changed` finding? **Recommend:** block. A 404 that becomes a 204 breaks clients silently, and the fix is one line that also works in v4.
8. **Names of findings:** slugs such as `express-response`, or `EXP` codes? **Recommend:** slugs. `EXP` codes are for failures of a running application, and about 30 more would lengthen every `AGENTS.md`.
9. **The five RFC corrections** listed at the top: amend the RFC in a separate PR? **Recommend:** yes, before item 3 is designed. Two of them change it.
