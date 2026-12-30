---
"@expressots/compat": patch
---

- `addContentNegotiation()`: data that the framework's own XML, YAML or CSV formatter cannot write, such as an entity that contains itself and has a `toJSON()`, is sent as JSON again. It was a 500, also for a browser. A formatter of the application or a `transform` that throws stays a 500, and so does CSV with `fields`.
- A promise of a middleware that rejects with `"route"` or `"router"` is an error now inside `use()`, `when()`, `addConditional()` and `MiddlewareProfiler.wrap()`, like any other value. It counted as "go on". `next("route")` stays what it is in Express.
