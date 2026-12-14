# ExpressoTS v5 preview

An application written with the v5 API, which ExpressoTS 4.6 ships as a preview in `@expressots/core/next`. It shows the new signatures end to end:

- deny-by-default guards with a typed principal;
- zod-checked routes;
- an event with a deferred listener;
- an interceptor;
- ExpressoTS Studio, drawn from the application's own data.

> **Preview.** Until 5.0 the v5 API can change between minor releases. The versions here are pinned exactly.

## Run it

```sh
npm install
cp .env.example .env
npm run dev          # http://localhost:3000/api, with the Studio agent
npm run studio       # in a second terminal: ExpressoTS Studio on http://localhost:3333
```

The demo authenticator accepts two Bearer tokens from `.env`:

| Token          | Caller | Roles         |
| -------------- | ------ | ------------- |
| `admin-token`  | Ada    | admin, member |
| `member-token` | Bo     | member        |

## Try it

```sh
curl localhost:3000/api/health                                    # 200: public
curl -i localhost:3000/api/users                                  # 401 + WWW-Authenticate: deny by default
curl -X POST localhost:3000/api/users -H 'authorization: Bearer member-token' \
     -H 'content-type: application/json' -d '{"name":"Grace","email":"grace@example.com"}'   # 201
curl -X POST localhost:3000/api/users -H 'authorization: Bearer member-token' \
     -H 'content-type: application/json' -d '{"name":"A","email":"nope","role":"x"}'        # 400, each field named
curl -i -X DELETE localhost:3000/api/users/1 -H 'authorization: Bearer member-token'     # 403: admin only
curl localhost:3000/api/admin/audit -H 'authorization: Bearer admin-token'              # the event's audit trail
curl localhost:3000/api/admin/metrics -H 'authorization: Bearer admin-token'            # the interceptor's timings
```

## What to look at

| File                               | What it shows                                                                                                        |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `src/app.ts`                       | `createApp()`: a prefix, the authenticator, deny-by-default guards, an interceptor for every route                   |
| `src/users/user.controller.ts`     | Route options with schemas and guards; the handler's one object; `principal` typed by the route's guard; typed roles |
| `src/health.controller.ts`         | `public: true`: the one route open without a token                                                                   |
| `src/auth/token.auth.ts`           | An authenticator: who is calling, once per request, only on guarded routes                                           |
| `src/auth/roles.ts`                | `defineRoles`: `Roles.require("admni")` does not compile                                                             |
| `src/users/user.service.ts`        | `inject()`, one instance per application, `emit(event, { defer: true })`                                             |
| `src/audit/audit.listener.ts`      | `@OnEvent`, running after the response                                                                               |
| `src/audit/admin.controller.ts`    | Guards for a whole controller                                                                                        |
| `src/common/timing.interceptor.ts` | An interceptor that injects a service                                                                                |
| `test/app.spec.ts`                 | Tests through `app.handler`: no server, no port                                                                      |

Change a handler's type so it no longer fits its route, for example `params: { id: string }` on `GET /users/:id`, and the compiler stops with `TS1241`. Read `principal` in a route with no guard of its own, and it does not compile either.

## In Studio

Open http://localhost:3333 while `npm run dev` runs:

- **Routes:** every route with its guards and interceptors, and which are public.
- **Requests:** each call recorded with its response, with tokens and secrets redacted.
- **Map:** controllers, services, the module, and who needs whom, drawn from `app.describe()` rather than by reading the source.

## Scripts

| Script                           | What it does                    |
| -------------------------------- | ------------------------------- |
| `npm run dev`                    | Runs `src/main.ts` with reload  |
| `npm run build` / `npm run prod` | Compiles to `dist/` and runs it |
| `npm test`                       | Runs the tests                  |
| `npm run studio`                 | Starts the Studio UI            |

## Documentation

The v5 preview section of the docs: https://doc.expresso-ts.com/docs/category/v5-preview
