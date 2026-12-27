---
"@expressots/micro": patch
"@expressots/core": patch
---

- `micro().use(path, …)` refuses a path with a pattern, such as `"/admin/*"`, `"*"` or `"/api/:id"`, with `EXP4006`. The path is a plain prefix that covers itself and everything below it, and the error names the line to write: `use("/admin", …)`, or `use(…)` without a path for every request.
- `serve()` and `toNodeHandler()` answer TRACE with 400 before the application sees it, with the light request too, as with `lightweight: false`.
