---
"@expressots/micro": patch
"@expressots/studio-agent": patch
---

ExpressoTS Studio and `expressots inspect` see `@expressots/micro` applications. Until now they read only applications built with adapter-express: a micro app showed no routes and recorded nothing.

`expressots inspect` and Studio's map read the routes and middleware of a `micro()` imported from `@expressots/micro`, as they do for adapter-express's. With `@expressots/studio-agent` installed, `serve()` from `@expressots/micro/node` starts the Studio agent in development, as adapter-express does: Studio lists the routes from `app.routes()`, and records each request and response with secrets redacted. `serve(app, { studio: true })` starts it in any environment; `{ studio: false }` or `EXPRESSOTS_STUDIO=false` turns it off. An agent that is installed but fails to load is reported, not passed over in silence.

The agent records through `agent.wrapFetch(handler)`, which sees only the `Request` and the `Response`, so it works on any server. A response micro builds from a plain value is read without becoming a Fetch `Response`, and a stream such as server-sent events is never held up. Routes from a fetch-native app are given with the new `appRoutes` option.
