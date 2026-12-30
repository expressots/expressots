---
"@expressots/adapter-express": patch
---

- A promise that rejects with `"route"` or `"router"` is an error now for a middleware given as an instance or a `BaseMiddleware`, like any other value: on a route, a controller, a path and the application. It counted as "go on". `next("route")` stays what it is in Express, and so does a plain function.
- An error of a middleware in `when()`, `unless()`, `combine()` or `sequence()` that comes after the request has gone on is in the log now. It was dropped.
