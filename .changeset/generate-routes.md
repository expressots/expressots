---
"@expressots/cli": patch
---

`expressots generate` gives a file its own name, and two resources of a feature their own routes:

- With `opinionated: false`, a name that has its schematic's name in it is kept. `g p provider-x` wrote `providers-x.provider.ts` with the starter's `scaffoldSchematics`; it now writes `provider-x.providers.ts`, as `g p x` writes `x.providers.ts`. Entities, guards and interceptors had the same fault.
- In the opinionated layout, `g s user/create` and then `g s user/list` both got the route `/user`, and nothing said so. The first keeps `/user`. A controller that finds its route taken gets its own name behind the folders, `/user/list`, and the command says so, as with `opinionated: false`. This does not look at the method: a `post` and a `get` get two routes too.
- In a v5 project, a route that the project answers already is refused before anything is written, with a command that works: the application did not start with both (`EXP1009`). In the v5 starter, `g s users` was one.
