---
"@expressots/micro": patch
"@expressots/core": patch
---

- A path written in plain letters, such as `/café`, `/a b` or `/menü/:id`, matches what a browser sends for it: in routes, `app.use(path)`, `globalPrefix`, and v5's controllers and `prefix`. The encoded form, `/caf%C3%A9`, works as before. `routes()`, `describe()`, `expressots inspect` and the OpenAPI document show the path as you wrote it.
- v5 stops at start (EXP1009) when two routes differ only in how a letter is written, `/café` and `/caf%C3%A9`, and no longer when they differ in the case of a letter outside A to Z, which are two paths.
- A body over `maxBodySize` is answered with 413 also when a middleware holds an unread `request.clone()`.
