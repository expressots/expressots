# Agent instructions

ExpressoTS **v5 preview** (4.6): the v5 API from `@expressots/core/next`. Do not use v4 APIs (`AppExpress`, `@provide`, `@controller`, `@body()`, `@inject` from `@expressots/core`).

## Writing code

- Import everything from `@expressots/core/next`; `serve` from `@expressots/micro/node`.
- A provider is `@Injectable()` and listed in a module's `providers`. Get dependencies with `inject(Service)` in a field. Values use a typed token: `token<string>("NAME")`.
- A route: `@Get("/:id", { params, query, body, status, guards, interceptors, public })`. Schemas are zod. The handler takes one object: `{ body, params, query, principal, request, env }`, and returns the response: a value as JSON, a `Response`, or `undefined` for 204.
- Errors: `throw new HttpError(status, message)`.
- **Every route needs a caller** (`guards: [RequireAuth()]` in `src/app.ts`). Mark a route `{ public: true }` to open it.
- To read `principal`, the route itself names a guard: `guards: [RequireAuth<Account>()]` or `Roles.require<Account>("admin")`. Without one it does not compile.
- Roles come from `src/auth/roles.ts` (`Roles.require(...)`).
- Side effects (connecting to a database) go in `onBootstrap()`, not a constructor.
- Events: a class, published with `inject(EventEmitter).emit(new Event(...))`, handled by `@OnEvent(Event)` on a provider.

## Commands

- `npm run dev`, `npm test`, `npm run build`.
- `TS1241` on a route decorator means the handler's type does not fit the route's options. Read the two types after it.

## Error codes

| Code    | Meaning                                       | Fix                                                                       |
| ------- | --------------------------------------------- | ------------------------------------------------------------------------- |
| EXP1001 | Nothing provides a dependency                 | Add the class to a module's `providers`                                   |
| EXP1003 | A singleton injects a request-scoped provider | Make the injecting class request-scoped, or pass the value as an argument |
| EXP1004 | Dependency cycle                              | Move what both need into a third provider                                 |
| EXP1005 | `inject()` outside a field or constructor     | Call it in a field of a provider or controller                            |
| EXP1006 | A token provided twice                        | Keep one provider                                                         |
| EXP1007 | A guarded route, no authenticator             | `createApp(..., { authenticate })`                                        |
| EXP1008 | `@OnEvent` on a request-scoped provider       | Make the provider application-scoped                                      |
| EXP2005 | 401: no authenticated caller                  | Send a valid Bearer token, or mark the route public                       |
| EXP2006 | 403: the caller lacks a role                  | Check the route's guards                                                  |
| EXP3003 | 400: a schema refused the request             | Read `errors[].in` and `errors[].field`                                   |
| EXP4003 | 503: `onBootstrap()` failed                   | Fix the logged error and restart                                          |
