---
"@expressots/adapter-express": patch
---

A request to a controller costs less: about 14% less CPU on a route that returns a small JSON object.

Measured on one machine, as CPU time of the server process per request, with the application of the HTTP comparison in the benchmark repository: 194 microseconds before, 167 after. In the same session Express, which the framework runs on, took 126, and NestJS 146.

- The controller, method and guards of the route were written onto every request as five fields (`req.__expressotsController` and four more). Five fields added to the object Node and Express have already filled moves it out of the engine's fast representation, which slows every later read of the request. They are now kept beside the request and read through accessors, so a reader sees the same five fields. This is the largest single part of the gain.
- With no auth provider, the request context is made without a promise.
- What a route renders, how its response is negotiated and whether a parameter names a schema are read once, when the route is registered.
- The validation service is not called for a route it has nothing to validate on.
- A handler that returns a value, not a promise, is not waited for.
- The middleware that sets the default status code no longer builds a path to look up when no route declares a status code, and compiles the patterns of routes with parameters once, where it compiled them for every request without an exact match.

No behaviour changes. One timing does: with no auth provider, the middleware that follows the request context now runs in the same tick, where it ran one tick later.
