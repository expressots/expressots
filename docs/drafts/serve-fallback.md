<!--
Draft for the docs site (expressots/expresso-site-doc): a section for the page
about serve() and for the page about migrating from v4. It goes in both docs/
and versioned_docs/version-4.0.0/.
-->

# Run a v4 application behind a v5 one

On Node, `serve()` takes a `fallback`: a Node request listener that answers every request no v5 route matches. An Express application is such a listener, so a v4 application and a v5 one can share one process and one port while you move routes over, with no proxy.

```ts
import { serve } from "@expressots/micro/node";
import { app } from "./app"; // createApp([...])
import { legacy } from "./legacy"; // an Express application

await serve(app, { port: 3000, fallback: legacy });
```

`serve()` runs the v5 providers' `bootstrap()` first and listens only when they have finished. If one fails, no port is opened.

| Request                                       | Answered by                         |
| --------------------------------------------- | ----------------------------------- |
| A v5 route matches                            | v5, including its own 404s and 401s |
| No v5 route matches                           | The fallback                        |
| No v5 route matches, and there is no fallback | v5, with the 404 problem document   |

## Use a v4 `AppExpress` application

`AppExpress` builds its Express application inside `listen()` and has no method that returns it without listening. Until it has one, start it on a free port, close that port, and pass requests to its server:

```ts
import { bootstrap } from "@expressots/core";
import { serve } from "@expressots/micro/node";
import { app } from "./app"; // v5
import { App } from "./v4/app"; // extends AppExpress

const v4 = await bootstrap(App, { port: 0 });
const legacy = await v4.getHttpServer();
await new Promise((resolve) => legacy.close(resolve));

await serve(app, {
  port: 3000,
  fallback: (req, res) => {
    legacy.emit("request", req, res);
  },
});
```

- **Close the v4 port.** While it is open, a caller can reach v4 directly, past v5's guards. With the code above it is open only for a moment during the start.
- **Shutdown signals:** a v4 application handles `SIGTERM` and `SIGINT` itself and ends the process, without waiting for v5. If v5 providers have a `shutdown()`, return `app.stop()` from the v4 application's `serverShutdown()`. v4 then logs "Server is not running", because its own port is already closed.
- **Studio:** both applications start a Studio agent in development, on the same port. Turn one off, for example with `serve(app, { studio: false, ... })`.

## Move a route

1. Write the route in v5, with its guards.
2. Delete the v4 controller method.

From step 1 on, v5 answers the route. Do step 2 all the same: a copy left in v4 is code nobody runs, and middleware in v4 that rewrites requests, such as a method override, could still reach it.

A path can be split between the two: with `GET /users/:id` in v5 and `DELETE /users/:id` still in v4, each answers its own method.

## What the fallback receives

It receives Node's own `IncomingMessage` and `ServerResponse`. The URL and headers are as they were sent and the body has not been read, so v4's body parsers, uploads and streams work unchanged.

**v5 middleware runs first**, for every request, as `createApp(..., { middleware })` always has. It can refuse a request before v4 sees it. Two rules follow:

- Do not read the body in application-wide middleware. A request that then goes to the fallback is answered with 500, and the error says what to change. Read the body in a handler, or in a route's own middleware.
- Do not change the response of a request v4 answered. It has already been sent, and what `next()` returns carries only its status, for logs and timing.

v5 guards and interceptors belong to v5 routes. They do not run for the fallback, so v4 keeps its own.

**CORS:** v5 answers `OPTIONS` for a path that has a v5 route, and lists v5's methods only. If browsers call your API from another origin, put the CORS middleware in v5's `middleware`, where it answers preflights for both applications.

## Requests that are never handed over

v5 keeps every request its routes match, however it is written: `/Users/7/` and `/users/7` are the same route, `HEAD` goes with `GET`, and `OPTIONS` on a route's path is v5's.

Some paths mean one thing to v5 and another to Express. `/users/..` is `/` in v5, as in a browser, but in Express it is `/users/:id` with the id `..`. Handing it over could reach the old v4 copy of a route that v5 now guards. When no v5 route matches such a path, v5 answers 404 itself. These are paths with `.` or `..` segments (also written `%2e`), a backslash, a raw `#`, or two slashes at the end. Browsers and HTTP clients do not normally send them.

## Errors

| The fallback                                                 | The caller gets                                        |
| ------------------------------------------------------------ | ------------------------------------------------------ |
| Throws, or returns a promise that rejects, before it answers | 500 with a problem document, as for a v5 handler       |
| Fails the same way after it has begun to answer              | A closed connection, since the status is already sent  |
| Throws inside an Express handler                             | Express's own error answer, or your v4 error handler's |

An error thrown later, in a timer or an event callback, reaches neither application and ends the process, as in any Node program.

## Limits

- **Node only.** Workers and the other Fetch runtimes have no Node request to pass on.
- **WebSockets** do not pass through `fallback`. Attach them to the server `serve()` returns.
- **Studio** records the requests v5's routes answer, not those handed to the fallback.
- **Your own server:** `toNodeHandler(app, { fallback })` gives the same listener for `https.createServer()`. Call `await app.start()` yourself before you listen.
- **Cost:** v5 routes cost the same with a fallback as without one. Passing a request to Express adds about 8 µs of CPU to Express's own cost.
