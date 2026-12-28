# 13-micro-api

A small service in one file, `src/api.ts`, with `micro()` of `@expressots/micro`: routes and middleware, without classes, modules or a container.

## Run

Node.js 22.9.0 or newer.

```bash
npm install
npm run dev          # http://localhost:3000
```

No setting is needed. For another port, copy `.env.example` to `.env` and set `PORT`.

## Try it

```bash
curl -i localhost:3000/          # 200: what this is
curl -i localhost:3000/health    # 200: status, uptime, time
curl -i localhost:3000/users     # 200: three users and their number
curl -i localhost:3000/nope      # 404: a problem document with code EXP2003
```

## How it works

- What a handler returns is the answer: an object is sent as JSON, a string as text, a `Response` as it is.
- Every error is a problem document (RFC 9457). An error that is not meant for the caller is a 500 without its text in production, and the log has it. To answer with a status of your own, throw `new HttpError(404, "No such user")` from `@expressots/micro`.
- `serve()` stops on SIGTERM and SIGINT, after the requests under way.
- `micro()` checks no schemas. A route that takes a body is safer with `createApp()`, as in [15-openapi-studio](../15-openapi-studio/).
- The routes are open to everyone. [16-oauth-sign-in](../16-oauth-sign-in/) shows a sign-in.

## Files

| File               | What it does                                |
| ------------------ | ------------------------------------------- |
| `src/api.ts`       | The whole service: its routes and its start |
| `test/api.spec.ts` | Calls the running service on a free port    |

## Tests

```bash
npm test
```

## Next

- [Middleware](https://doc.expresso-ts.com/docs/v5-preview/middleware): CORS, security headers, rate limit, request log
- [Routes](https://doc.expresso-ts.com/docs/v5-preview/routes): the same with controllers and schemas
