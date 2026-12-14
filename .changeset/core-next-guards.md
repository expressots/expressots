---
"@expressots/core": minor
---

The v5 preview in `@expressots/core/next` gains guards and the principal, interceptors and events (4.6.0, step 2; design approved on 14 December).

- **Authentication:** `createApp(AppModule, { authenticate: JwtAuth })` names a provider that says who is calling, once per request and only on guarded routes. A public route never pays for it.
- **Guards in a route's options:** `{ guards: [requireRoles("admin")] }`. The handler's `principal` is typed by the route's guards (`Principal<T>`); a handler that reads it on a route with no guard does not compile. Built in: `requireAuth`, `requireRoles`, `combineGuards` (all of them, as in v4), `anyGuards`, and `defineRoles(["admin", "editor"] as const)` so a misspelled role does not compile. A guard class can `inject()`.
- **The principal is plain, synchronous data** (`details`, `roles`, `isInRole()`), so a missing `await` cannot let a caller through as v4's `isAuthenticated()` can. A guard is `{ name, check(context) }`.
- **Deny by default:** guards in `createApp` apply to every route, and `public: true` opens one explicitly. In development, a write route that no guard protects is reported at start.
- **Refusals:** 401 with `WWW-Authenticate` (EXP2005) when there is no caller, 403 (EXP2006) when the caller is refused, both with `Cache-Control: no-store` and never naming a role. Guards run before a route's schemas. A guarded route with no authenticator stops the start (EXP1007).
- **Interceptors:** `intercept(context, next)` around a handler, with `next` a plain function, from `createApp`, the controller and the route, outermost first; they see the route, the checked input and the principal.
- **Events:** as in v4, a class marked `@onEvent(EventClass)` implements `EventHandler` with `handle(event)`, and is listed in a module; `inject(EventEmitter)` publishes. `emit()` awaits listeners in priority order and keeps going past a failing one; `emit(event, { defer: true })` runs them after the response, through `waitUntil` on Workers. A handler made per request stops the start (EXP1008). `on()` writes a listener as data.
- **`describe()`** lists each route's guards, interceptors and `public`, the authenticator, and the listeners.

A guarded route costs about what Hono's `bearerAuth` route costs, and 4 to 5 times less than NestJS with a guard. Without a socket, a v5 route costs within 0.3 µs of the same `@expressots/micro` route.
