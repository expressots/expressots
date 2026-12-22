---
"@expressots/micro": minor
"@expressots/adapter-express": minor
---

`serve(app, { fallback: await v4.getRequestListener() })` stops the v4 application behind it by itself, so its `shutdown()` and `serverShutdown()` hooks run without a line for them in `main.ts`.

- It stops the v5 application first, then v4, also when the first fails, and once: on SIGTERM and SIGINT, when the server is closed, and when `serve()` fails to start. After a signal the exit status is 1 if either failed; a v4 provider whose `shutdown()` fails is only logged, as with `bootstrap()`. `shutdown.timeout` covers both together.
- A `main.ts` that still has `stop: () => app.stop().finally(() => v4.stop())` works as before: v4's hooks run once.
- In production a fallback that did not stop cleanly, or took too long, is one line of JSON. "The server stopped" is logged once both halves have stopped, and "The server did not start" after the fallback was stopped.
- `AppExpress.stop(signal?)` hands the signal to the hooks, and `serve()` passes the one it stops on.
- An Express application, or any `(req, res) => ...`, given as `fallback` is served as before and not stopped. `toNodeHandler()` stops nothing.
- `serve()` with a port that is not one, such as `"abc"`, now stops the application it had started before it rejects.
