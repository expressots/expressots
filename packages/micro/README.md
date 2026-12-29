# @expressots/micro

A micro HTTP runtime built on the Fetch API. A handler takes a `Request` and returns a `Response` or a value, so the same application runs on Node, Cloudflare Workers, Bun and Deno, where its test suite runs, and is written for any runtime with the Fetch API, such as Vercel Edge. The package imports nothing from Node outside its Node adapter, and needs no `nodejs_compat` flag on Workers.

```sh
npm install @expressots/micro
```

## An application

```ts
import { HttpError, micro } from "@expressots/micro";

const app = micro({ globalPrefix: "/api" });

app.get("/users/:id", (request, ctx) => {
  const user = users.get(ctx.params.id);
  if (!user) throw new HttpError(404, `User ${ctx.params.id} not found`);
  return user;
});

app.post("/users", async (request, ctx) => {
  const body = await ctx.body<{ name: string }>();
  return new Response(JSON.stringify(users.create(body.name)), { status: 201 });
});
```

What a handler returns is the response:

| Returned                                       | Response                                                                    |
| ---------------------------------------------- | --------------------------------------------------------------------------- |
| a `Response`                                   | sent as it is, so a status, headers or a stream are yours to set            |
| a string                                       | `text/plain`                                                                |
| `undefined`                                    | 204 No Content                                                              |
| a `ReadableStream`, `ArrayBuffer`, typed array | the body, as `application/octet-stream`                                     |
| a `Blob` or `File`                             | the body, with its own `type`, or `application/octet-stream` if it has none |
| anything else                                  | JSON                                                                        |

A string is text, so one made from what a caller sent cannot run as a page. To send HTML, return `new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } })`.

**A file someone uploaded** has the `type` its sender wrote, not one the server checked. Name the type yourself when you send it back, and have it saved, not opened:

```ts
app.get("/files/:id", async (_request, ctx) => {
  const file = await load(ctx.params.id); // the File from ctx.body()
  return new Response(file, {
    headers: {
      "content-type": "application/octet-stream", // or a type you checked, such as image/png
      "content-disposition": "attachment",
      "x-content-type-options": "nosniff",
    },
  });
});
```

The second argument, `ctx`, holds `params`, `query` (a repeated key is an array; the object has no prototype, so any name is a plain name), `url`, `env` (a Worker's bindings), `waitUntil()`, `state` for values middleware passes on, `clientAddress` ([on Node](#the-clients-address)), and `body()`, which reads the body once and parses it by its `Content-Type`. A body over 1 MiB is answered with 413; `micro({ maxBodySize })` changes the limit, and `ctx.maxBodySize` changes it for one request, before the body is read. The limit is for `ctx.body()` alone: `request.text()`, `request.json()` and the request's other readers take a body of any size. For one route, set it in a middleware of that route:

```ts
const upTo5MiB: Middleware = (_request, ctx) => {
  ctx.maxBodySize = 5 * 1024 * 1024;
};
app.post("/avatar", signedIn, upTo5MiB, async (request, ctx) => save(await ctx.body()));
```

A middleware that reads the body earlier reads it under the limit of that moment. A smaller limit set later still refuses the body; a larger one does not bring back a body already refused.

A limit is a whole number of bytes, and `0` is no limit. Anything else, such as the `NaN` of `Number(process.env.X)` when it is unset, stops `micro()` with `EXP4006`; set on `ctx`, it is answered with 500 and the body is not read.

Paths match as Express matches them: in any case, with or without a trailing slash. `:name` is a parameter, also inside a segment (`/files/:name.:ext`), and `*name` as the last segment is the rest of the path. `app.routes()` lists the routes.

Write a path in plain letters, `/café` or `/a b`, or encoded, `/caf%C3%A9`: both match what a browser sends. `routes()` shows it as you wrote it. "In any case" is for A to Z: `/É` and `/é` are two paths. A `%` in a path stands as it is, and a request is not decoded to find its route: `/%61dmin` is not `/admin`.

## Middleware

```ts
app.use(async (request, ctx, next) => {
  const started = Date.now();
  const response = await next();
  response.headers.set("server-timing", `total;dur=${Date.now() - started}`);
  return response;
});

app.use("/admin", (request) => {
  if (!request.headers.get("authorization")) return new Response(null, { status: 401 });
});
```

Middleware answers by returning a value, as a handler does, or lets the request go on by returning `next()` or nothing. `next()` resolves with the response to an error thrown further in, as with any other response, and never rejects: what middleware does to a response, it does to a problem document too. To answer an error differently, use `setErrorHandler()`. Middleware runs in the order it was added among the routes, as in Express. Middleware for one route goes before its handler: `app.get("/orders/:id", loadOrder, showOrder)`.

The path in `app.use("/admin", …)` is a plain prefix: it covers `/admin` and everything below it. It takes no pattern: `"/admin/*"`, `"*"` or `"/api/:id"` stops the start with `EXP4006` and the line to write instead. Leave the path out to cover every request.

### CORS and security headers

`@expressots/micro/middleware` has `cors()` and `secureHeaders()`. They work in `micro()` and in `createApp()` from `@expressots/core`, and an application that does not import them carries none of their code.

```ts
import { cors, secureHeaders } from "@expressots/micro/middleware";

app.use(cors({ origin: "https://app.example.com", credentials: true }), secureHeaders());

// v5: createApp([AppModule], { middleware: [cors({ origin }), secureHeaders()] })
```

Add them for the whole application, first, before the routes and other middleware. They cover every answer given after them, errors and 404s included, and `cors()` answers the browser's preflight requests, which match no route. What a `fallback` answers keeps its own headers.

**`cors()`** needs an `origin`: without one the application does not start. `"*"`, for any site, has to be written, and never goes with credentials (cookies), so no site can act as a signed-in user. Its options have the names of the `cors` package:

| Option           | Default                                       | Takes                                                                       |
| ---------------- | --------------------------------------------- | --------------------------------------------------------------------------- |
| `origin`         | required                                      | an origin, a list, `"*"`, or `(origin) => boolean`, which must not be async |
| `credentials`    | `false`                                       | `true` only with named origins: with `"*"` the application does not start   |
| `methods`        | GET, HEAD, POST, PUT, PATCH, DELETE           | a list                                                                      |
| `allowedHeaders` | Content-Type, Authorization, X-Requested-With | a list: the headers a preflight asks for are never echoed                   |
| `exposedHeaders` | none                                          | a list                                                                      |
| `maxAge`         | `600`                                         | seconds a browser keeps a preflight's answer                                |

CORS decides which pages may read an answer. It does not stop a request from being handled: that is a guard's work.

**`secureHeaders()`** sends `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: no-referrer` and `Cross-Origin-Resource-Policy: same-origin`. Each option has helmet's name and takes the header's value, or `false` to leave the header out. helmet's other headers are sent when you give them a value. Two of them are yours to decide: `strictTransportSecurity`, when this application's domain is always served over HTTPS, and `contentSecurityPolicy`, when it serves HTML.

```ts
secureHeaders({
  xFrameOptions: "DENY",
  strictTransportSecurity: "max-age=31536000; includeSubDomains",
  contentSecurityPolicy: {
    directives: { scriptSrc: ["'self'", "https://cdn.example.com"], upgradeInsecureRequests: null },
    reportOnly: true,
  },
});
```

`contentSecurityPolicy` takes the whole policy as a string, or `{ directives }`, changes to helmet's default policy; `{}` sends that policy as it is.

A header the handler sets on its own `Response` stays, for example a policy with a nonce. A wrong option stops the start with code `EXP4006` and the fix.

### Request log

`requestLog()`, also from `@expressots/micro/middleware`, writes one line for each answered request. Nothing is logged for requests unless you list it. It works on every runtime.

```ts
import { cors, requestLog } from "@expressots/micro/middleware";

app.use(requestLog(), cors({ origin }));

// v5: createApp([AppModule], { middleware: [requestLog(), cors({ origin })] })
```

**Put it first.** It logs what is answered after it: 404s, refusals, 429s, preflights and errors too. A middleware before it that answers is not logged.

```
GET /api/users/7 200 3.12 ms 203.0.113.9
```

That is development. In production it is [a line of JSON](#logs) with `method`, `path`, `statusCode`, `durationMs` (until the response is made, not until it is sent; on Workers the clock moves only when the Worker waits for something) and `clientAddress`, [where the runtime gives one](#the-clients-address).

- The query string, headers, cookies and bodies are never logged: they carry tokens and personal data. The path is, so do not put a secret in one.
- **The client's address is personal data** in many countries. `requestLog({ clientAddress: false })` leaves it out.
- A request Node cannot read as HTTP, or whose URL is not valid, is answered with 400 before any middleware and is not logged. So is one whose `Host` is more than a host with an optional port, or whose target is neither a path nor `http(s)://` and a host, such as `OPTIONS *`.

### Rate limit

`rateLimit()` from `@expressots/micro/node` limits how often one client may call, 100 requests a minute unless you say otherwise. Put it on the routes that need it, such as sign-in, not on the whole application: people behind one address share a limit.

> **Behind a proxy or a load balancer, set `trustProxy`** ([the client's address](#the-clients-address)). Without it every client has the proxy's address, so all of them share one limit and a single one can use it up for everybody.

```ts
import { rateLimit, serve } from "@expressots/micro/node";

app.post("/sign-in", rateLimit({ windowMs: 60_000, max: 10 }), signIn);

// v5: @POST("/sign-in", { public: true, middleware: [rateLimit()], body: SignIn })

await serve(app, { port: 3000, trustProxy: 1 }); // behind one proxy
```

Past the limit the answer is a 429 problem document with `Retry-After` and `Cache-Control: no-store`, before guards, schemas and the handler run.

- **On a route** it covers what the route matches, in any case and with a trailing slash. For all routes under a path, `app.use("/auth", rateLimit())` matches the same way; write the whole path, since `globalPrefix` is not added.
- **`max` requests** may come at once, and they come back evenly: with 10 a minute, one every six seconds. A new window brings no second burst.
- **Each call is a limit of its own.** To share one between routes, keep it in a variable: `const signInLimit = rateLimit()`.
- **An IPv6 client** is counted by its /64, since one subscriber has that many addresses.
- **Each process counts for itself.** With four processes a client gets up to four times the limit, and a restart forgets the counts. For one limit across processes, use your proxy's.
- **Memory is bounded:** at most 100,000 clients for each of two windows, about 14 MiB (30 with IPv6). Past that the client seen first is forgotten.
- **Without a client address** requests share one limit and a warning says so. An exported handler has none: on Bun and Deno, start the application with `serve()` instead. Neither has a test that calls `app.handler()`. Under `createTestApp(app)` they all come from 127.0.0.1, so they share one limit with no warning.

On Workers, use Cloudflare's own rate limiting: no client address is known there, and a Worker's memory is not shared between its instances.

## Errors

Every error is answered with an RFC 9457 problem document (`application/problem+json`), with the same types and codes as the rest of ExpressoTS. A route that does not exist is answered with 404 and code `EXP2003`; in `development` and `test` the document lists the closest routes in `suggestions`. An `HttpError` is answered with its status, message, `errorCode` and `details`. An error answered with 401 or 403 is sent with `Cache-Control: no-store`; a `Response` of your own keeps the headers you gave it.

**Only a message meant for the client is sent:** that of an `HttpError`, of core's `AppError`, or of an error with a `status` and `expose: true`, as `http-errors` sets it. Any other error is logged and answered with code `EXP2002` and no text of its own. It keeps its `status` or `statusCode` from 400 to 599, and is a 500 without one. The error of an HTTP client or an SDK has the status another server answered, so throw your own to tell the caller more:

```typescript
if (error.status === 404) throw new HttpError(404, "No such order");
```

In `development` and `test` the message of any error is sent, to help you find the cause. In every other environment, such as `production`, `prod` or `staging`, it is only in the log.

The environment is `NODE_ENV`. When it is not set, it is `"production"` on every runtime, so set `NODE_ENV=development` to see details. `node --test` and `deno test` do not set it; Jest, Vitest and `bun test` set `test`. `micro({ environment })` decides over `NODE_ENV`. `createApp()` in `@expressots/core` follows the same rule, and says why it did not start (503, `EXP4003`) only when `environment` or `NODE_ENV` is `"development"`.

`app.setErrorHandler((error, request, ctx) => ...)` answers errors your way. When it returns nothing, the problem document is sent.

## Logs

In production, what this package and `createApp()` log is one line of JSON for each entry, so a log collector keeps a stack together: errors whose text was not sent and every 5xx, failed listeners and `waitUntil()` work, a start that failed, and the start and stop of `serve()`. Elsewhere it is text. The environment is the one above. A client that leaves before its body is there is no error: nothing is logged, and `requestLog()` shows the request with status 400.

```json
{"time":"2026-12-22T10:00:00.000Z","level":"info","severity":"INFO","message":"Listening on http://[::]:3000","address":"::","port":3000,"routes":12,"environment":"production"}
{"time":"2026-12-22T10:00:07.120Z","level":"error","severity":"ERROR","message":"Unhandled error in GET /api/users/7","method":"GET","path":"/api/users/7","error":{"message":"no rows","name":"Error","stack":"Error: no rows\n    at ...","cause":{"message":"connection reset","name":"Error","stack":"..."}}}
```

| Field                                                | What it is                                                                          |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `time`, `message`                                    | ISO 8601 in UTC, and what happened                                                  |
| `level`, `severity`                                  | `info`, `warn` or `error`, and the same in Google Cloud's words                     |
| `error`                                              | `name`, `message`, `stack` and `cause`, which is an error again, up to three deep   |
| `method`, `path`                                     | the request's; the path without its query                                           |
| `statusCode`, `durationMs`, `clientAddress`          | from [`requestLog()`](#request-log). Not `status`, which Datadog reads as the level |
| `address`, `port`, `routes` (a count), `environment` | from the start of `serve()`                                                         |

Errors and warnings go to stderr, the rest to stdout. A path cannot break a line or reach a terminal with control characters, and long texts are cut. An error's message is logged as it is: do not put a password or a token in one. On Workers, work given to `waitUntil()` that fails is logged by the platform.

This is not a logger for your own code, and there is nothing to configure: use `console` or the library you like.

## Running it

**Cloudflare Workers, Deno, Bun, Vercel Edge:** export the handler.

```ts
export default { fetch: app.handler };
```

On Workers, `@expressots/micro/cloudflare` gives typed tokens for KV, D1, R2 and Queue bindings, resolved from the env of the request being answered:

```ts
import { cloudflareBindings, servicesOf } from "@expressots/micro/cloudflare";

interface Env {
  SETTINGS: KVNamespace;
}

const Settings = cloudflareBindings<Env>().kv("SETTINGS");

const app = micro<Env>();
app.get("/theme", async (request, ctx) => ({
  theme: await servicesOf(ctx.env).get(Settings).get("theme"),
}));

export default { fetch: app.handler };
```

A token names a binding of the right kind, or the code does not compile. A Worker built this way needs no `nodejs_compat` flag. `cloudflareAdapter` in `@expressots/adapter-express` is unchanged.

**Node:**

```ts
import { serve } from "@expressots/micro/node";

await serve(app, { port: 3000 });
```

An application with `start()` and `stop()` methods is started before the server listens and stopped after it closes; if `start()` fails, no port is opened. A port another process has stops the start with `EXP4001`. In production `serve()` [logs](#logs) that, and its start and stop, so print your own "Listening on" in development only.

On SIGTERM and SIGINT, `serve()` stops accepting requests, finishes those in progress and their `waitUntil()` work, runs `stop()`, and ends the process: with status 0, or 1 when something was cut off or failed. All of it takes at most 8 seconds: requests are cut off after 6.4, so that `stop()` has time left. `serve(app, { shutdown: { timeout: 20_000 } })` changes the limit; keep it below what your platform waits before it kills the process (30 seconds on Kubernetes, 10 for `docker stop`). A second Ctrl+C ends the process at once; a repeated SIGTERM does not, so no request is lost to it. `serve(app, { shutdown: false })` leaves signals to you. Windows has no SIGTERM: there only Ctrl+C runs this.

The same holds from the moment `serve()` is called. On a signal while `start()` runs, no port is opened: `serve()` calls `stop()` at once and waits for both, for up to one timeout in all, then ends the process, with status 1 if `start()` or `stop()` failed or took too long; the log names which. `stop()` may find something that never started. That of a v5 application lets the `bootstrap()` that runs end and calls no other, so give one that can hang a time limit of its own. A second signal ends the process at once, which at a terminal is a second Ctrl+C.

In a check run (`expressots check`, or `EXPRESSOTS_CHECK=1`) `serve()` starts nothing and opens no port: it says so and returns a server that does not listen, so `server.address()` is `null`. A v4 application is checked where `main.ts` calls its `getRequestListener()`; one started only under a condition is checked only when the condition holds.

**`serve()` on Bun and Deno:** the behaviour and middleware suites, and `serve()`'s own (bodies, streaming, limits, `fallback`, signals), run on Bun 1.5.0 and Deno 2.9.9 through their `node:http`.

`toNodeHandler(app)` gives a `node:http` request listener for a server you create yourself. Request and response bodies stream in both directions, and a request's `signal` aborts when the client goes away.

#### The client's address

`ctx.clientAddress` is the address at the other end of the socket. `clientAddress(request)`, from `@expressots/micro/node`, gives the same where there is only the request: in a v5 handler, guard or authenticator. `X-Forwarded-For` is ignored, since anyone can send it.

Behind a proxy that address is the proxy's, for every client. Say which proxies are yours:

```ts
await serve(app, { trustProxy: 1 }); // one proxy or load balancer in front
await serve(app, { trustProxy: ["10.0.0.0/8", "2001:db8:1::/48"] }); // or their addresses
```

The header is then read from its right end, past your proxies and no further, so what a client puts in it is never used. Give the number only when clients cannot reach the application around the proxies, and give the exact one: with a number too high, a client can choose its address. A setting that would trust everyone (`true`, `"0.0.0.0/0"`) stops the start with `EXP4006`. A request that did not come through that many proxies, or whose entry is no address, has the socket's address. A link-local address in the list goes without its zone (`fe80::1`, not `fe80::1%eth0`), and is trusted on every interface; `clientAddress` keeps the zone. Left out, a request with the header is reported once in the log; `trustProxy: false` says there is no proxy.

`clientAddress` is `undefined` on a Unix socket without `trustProxy`, on a copy of the request (`request.clone()`), and on other runtimes. On Workers read `request.headers.get("cf-connecting-ip")`: Cloudflare sets it there, and only there. It is not read for you, because behind anything else a client can send it.

`serve(app, { fallback })` hands every request no route matches to another Node request listener, such as an Express application, instead of answering 404. The listener gets Node's own request with its body unread, so the two applications share one process and one port while routes move from one to the other:

```ts
import express from "express";

const legacy = express();
legacy.use(express.json());
legacy.post("/orders", (req, res) => res.status(201).json(req.body));

await serve(app, { port: 3000, fallback: legacy });
```

- This application's middleware runs first, for every request. It may answer, and it must not read the body of a request it lets through: that is a 500 whose message says so. What `next()` returns for a request the fallback answered carries the status only; changes to it are not sent.
- Middleware on a path, `app.use("/admin", …)`, sees the path as it was sent. Another spelling of it (`//admin`, `/%61dmin`) is not that path here, though the old application may read it as `/admin`: protect the files and routes it serves there.
- OPTIONS on a path that has a route here is answered here, with this application's methods. For CORS, answer preflights in this application's middleware, for both; each application sets the CORS headers of its own responses.
- A path Express could read as another one (`/users/..`, `/users\7`, a raw `#`, two slashes at the end) gets the 404, so it cannot reach an old copy of a route that has moved.
- The listener gets the path this application went by: a target that names its host (`GET http://host/orders`) reaches it as `/orders`.
- If the fallback throws, or returns a promise that rejects, before it has answered, the request is answered with 500 as for a handler.
- Studio records the requests this application's routes answer, and those a v4 application given as below answers. What any other listener answers is not in Studio, since it may have an agent of its own; for an Express application of yours, [add the agent's middleware](https://www.npmjs.com/package/@expressots/studio-agent) to it.

A v4 application is given as `fallback: await v4.getRequestListener()` ([`@expressots/adapter-express`](https://www.npmjs.com/package/@expressots/adapter-express)). `serve()` stops it after this application, within the same `shutdown.timeout` and also when this application's `stop()` hangs, on a signal, when the server closes, or when it cannot start. The v4 application is told how much of that time is left, so its `serverShutdown()` runs also when one of its providers hangs. Any other listener is yours to stop.

`toNodeHandler(app, { fallback })` takes it too, as it does `trustProxy`, and stops nothing. WebSocket upgrades are not requests: attach them to the server `serve()` returns.

Handlers on Node get a light request, which builds a full Fetch `Request` only when code needs one, and a value a handler returns is written without building a `Response`. Its headers are read from what Node parsed, and `ctx.url` from the request's target when the URL parser would give that back as it is; anything but `headers.get()`, or but reading the URL's `href`, `pathname` and `search`, builds the real object. Middleware can read and change that response's headers with `get`, `has`, `set`, `append`, `delete` and `getSetCookie` and it still is not built; iterating over them, `clone()` or reading the body builds it. That makes a request two to three times cheaper than building both. `instanceof Request` holds, and so that `new Request(request)` works, the adapter replaces `globalThis.Request` once with a subclass that accepts the light request, as Hono's Node server does. One difference remains: Node's `fetch()` does not take the light request as it is. Pass `request.clone()`, or `new Request(url, request)` to send it to another URL; in development the error says so. `serve(app, { lightweight: false })` builds a full `Request` for every request and changes no global.

A `Response` you return is sent as it is, its body as it streams, and `serve()` looks after what belongs to the connection:

- `return fetch(url)` passes the answer on. Where `fetch()` has unpacked the body, `Content-Encoding` and `Content-Length` are left out, as are the headers of the other connection (`Connection` and what it names, `Keep-Alive`, `Transfer-Encoding`, `Upgrade`, `Proxy-Authenticate` and the like). A copy, which `cors()` and `secureHeaders()` make, is handled the same.
- A `Content-Length` you set must be the body's. An answer that has more bytes or no body, or whose length is no number, is a 500 and logged. With too few bytes the connection is closed, without an answer or after the part that was sent, and so it is when the bytes too many come after a part was sent. The length of a value's JSON or text is always set for you.
- A request's body need not be read. On Node, up to 256 KiB of it is dropped, and the connection is kept; with more left, also after a 413, the client gets its answer and the connection closes. A stream you began to read is yours after the answer, too: cancel it when you need no more, as with over 256 KiB left it holds up the connection's next request.
- When the client leaves, the body is cancelled, so a file it was read from is closed.
- A connection holds at most 16 MiB of answers that wait for the one before them to be sent. With more it is closed, and a warning says so once. The server sends the answer under way first; a client that is still sending may not get all of it.
- An answer that cannot be sent becomes a 500 with `Cache-Control: no-store` and nothing of the first one's headers.

**ExpressoTS Studio:** with `@expressots/studio-agent` installed, `serve()` starts the Studio agent in development, that is where [the environment](#errors) is `"development"`; it does not where `NODE_ENV` is not set. Studio then lists the routes from `app.routes()` and records each request and response, with secrets redacted. `serve(app, { studio: true })` starts it in any environment, and `{ studio: false }` or `EXPRESSOTS_STUDIO=false` turns it off. `expressots inspect` reads the routes of a micro application from its source.

## License

[MIT](LICENSE.md)
