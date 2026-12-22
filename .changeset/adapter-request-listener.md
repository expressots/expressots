---
"@expressots/adapter-express": minor
---

`AppExpress` can answer behind a v5 application without a port of its own. `getRequestListener()` starts it as `listen()` does, with its middleware, routes, error handling and start hooks, and resolves to a Node request listener for `serve(app, { fallback })` from `@expressots/micro/node`:

```ts
const v4 = new App();
const fallback = await v4.getRequestListener();
const stop = () => app.stop().finally(() => v4.stop());

await serve({ ...app, stop }, { port: 3000, fallback });
```

- It opens no port, stops no other process, prints no banner, starts no Studio agent and handles no signal: `serve()` owns those. A start that fails rejects with the error `listen()` gives.
- `stop()` is new too: it runs the providers' `shutdown()` and `serverShutdown()`, once, and closes the server if `listen()` opened one.
- `listen()` does what it did.

The example for `setStudio()` now calls it in `globalConfiguration()`. In `configureServices()`, where it was shown, the agent has already started and the settings are ignored.
