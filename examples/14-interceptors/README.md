# 14-interceptors

A log line and the time of each request, with what v5 has in place of v4's `@Interceptor()` classes and `@UseInterceptors()`: middleware around the request, and `interceptors` around the handler, both listed in `createApp()`.

## Run

Node.js 22.9.0 or newer.

```bash
npm install
npm run dev          # http://localhost:3000/api
```

No setting is needed. For another port, copy `.env.example` to `.env` and set `PORT`.

## Try it

```bash
curl -i localhost:3000/api/demo    # 200, with the time in the header Server-Timing
curl -i localhost:3000/api/nope    # 404, timed and logged too
```

The first call logs three lines, the second only the last of them:

```
The demo payload is on its way
DemoController.demo 0.08 ms
GET /api/demo 200 1.94 ms ::1
```

## How it works

Choose by what the code has to see:

| Where                    | Sees                                                 | Here                                         |
| ------------------------ | ---------------------------------------------------- | -------------------------------------------- |
| Middleware               | Every request and its answer, 404s and refusals too  | `requestLog()`, which v5 has; `responseTime` |
| Interceptor              | The route, the checked input, the caller, the result | `timing`                                     |
| The handler or a service | What it does itself                                  | The line in `demo()`                         |

- Middleware is a function `(request, ctx, next)`. `next()` gives the answer also when something further in fails.
- An interceptor has `intercept(context, next)`, and `next()` throws what the handler throws, so `timing` measures in a `finally`. One that needs a provider is a class with `@provideSingleton()` and `inject()`.
- Both can stand on one route instead: `@GET("/", { interceptors: [timing] })`.
- In production `requestLog()` writes a line of JSON. There is no logger to inject: use `console` or your own library.
- `Server-Timing` tells every caller how long the work took. Leave it out where that says too much.
- `public: true` says that a route is meant to be open to everyone. [16-oauth-sign-in](../16-oauth-sign-in/) shows a sign-in.

## Files

| File                                     | What it does                               |
| ---------------------------------------- | ------------------------------------------ |
| `src/app.ts`                             | Lists the middleware and the interceptor   |
| `src/middleware/response-time.ts`        | Middleware: the time of the whole request  |
| `src/interceptors/timing.interceptor.ts` | Interceptor: the time of the handler alone |
| `src/demo/demo.controller.ts`            | The route, and the line it logs itself     |
| `src/main.ts`                            | Starts the server                          |

## Tests

```bash
npm test
```

## Next

- [Interceptors and events](https://doc.expresso-ts.com/docs/v5-preview/interceptors-events)
- [Middleware](https://doc.expresso-ts.com/docs/v5-preview/middleware)
