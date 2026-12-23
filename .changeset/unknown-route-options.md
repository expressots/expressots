---
"@expressots/core": minor
---

In the v5 preview (`@expressots/core/next`) a misspelled option is no longer ignored. `@DELETE("/:id", { guard: [Roles.require("admin")] })` compiled, started and left the route open; now:

- **It does not compile:** an unknown name in the options of `@GET` … `@DELETE` and of `defineController()`'s routes is reported where it stands, "Did you mean to write 'guards'?". Options kept in a const or spread in are checked too, and type the handler as before.
- **It does not start:** `createApp()` refuses an unknown name in a route's options, `@controller()`, `defineController()` and its own options with EXP4006, which names the route or class, the name, and the nearest one there is. `expressots check`, tests and `npm run dev`, which do not check types, all show it.

A function of your own that is generic over a route's options and passes them on (`<O extends RouteOptions>(options: O) => GET("/", options)`) no longer compiles: take `RouteOptions`, or call the decorator directly.
