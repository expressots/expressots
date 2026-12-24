---
"@expressots/adapter-express": patch
"@expressots/core": patch
---

`this.Middleware.add({ path, middlewares })` runs its middleware for the requests of its path with every way of writing the global prefix and the slashes: `/admin`, `admin` and `/admin/` are the same path, `/api`, `api` and `/api/` the same prefix, and a path that begins with the prefix, such as `/api/admin`, is taken as it is written too. It runs once for a request.

After this update a middleware may run that did not run before, so look at the paths you gave to `this.Middleware.add()`. An entry whose `path` is empty or missing was skipped before; it now runs for everything below the prefix.

- A path that fits no route is named at every start, with the nearest route (`EXP4014`). `expressots check` lists it.
- A path Express cannot read, such as `/files/*`, stops the start with an error that names it (`EXP4014`).
- The routes, the status of `@Http()`, `micro()`, `createMicroAPI()` and lazy modules read the prefix the same way.
- An error of an `async handler()` is given to the error handler.
