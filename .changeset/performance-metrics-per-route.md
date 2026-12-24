---
"@expressots/core": patch
---

The numbers of `PerformanceInterceptor` stand per route. All calls of `@Get("/:id")` in `@controller("/items")` are one entry, `GET /items/:id`, with the average of the route. Each address had an entry of its own.

- If you read `getMetrics()["GET /items/1"]` or `getEndpointMetrics("GET /items/1")`, read `"GET /items/:id"` now. The key of a route without a parameter is unchanged, `GET /items`, and has no global prefix, as before.
- The path is the key as the route declares it: `GET /files/*path`, `GET /items{/:id}`, and with the backslash where you escape a character.
- `/items`, `/items/` and `/Items` are the same route, and count in the same entry.
- The warning about a slow call still names the address that was called.
- Without a matched Express route, for example when you call the interceptor yourself, the key is the controller and its handler: `ItemsController.findOne`.
