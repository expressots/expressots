---
"@expressots/cli": patch
---

`expressots generate` gives a file its own name, and two resources of a feature their own routes:

- With `opinionated: false`, a name that has its schematic's name in it is kept. `g p provider-x` wrote `providers-x.provider.ts` with the starter's `scaffoldSchematics`; it now writes `provider-x.providers.ts`, as `g p x` writes `x.providers.ts`. Entities, guards and interceptors had the same fault.
- In the opinionated layout, `g s user/list get` and then `g s user/find get` both got `GET /user`, and nothing said so. The first keeps it. The second gets its own name behind the folders, `GET /user/find`, and the command says so. `POST /user` and `GET /user` still share the route.
- A v4 route is taken only when another controller answers the same method on the same path, also with `opinionated: false`, where the method did not matter. `@All` takes every method. A controller whose routes cannot be read (a computed path, a decorator the CLI does not know, `@Version`), or that has none yet, takes its whole prefix, as before.
- In a v5 project, a route that the project answers already is refused before anything is written, with a command that works: the application did not start with both (`EXP1009`). In the v5 starter, `g s users` was one.
- When a name is taken, the suggested folders are now `app`, `admin` and then `api`, which is the starters' route prefix.
