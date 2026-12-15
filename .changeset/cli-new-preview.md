---
"@expressots/cli": minor
"@expressots/shared": minor
---

`expressots new <name> --preview -p <package manager>` scaffolds the v5 preview: an application on the v5 API from `@expressots/core/next`, with guards, events, Studio and an `AGENTS.md`. The interactive prompt offers it as "Application (v5 preview)". `--preview` cannot be combined with `-t`, `--target`, `--preset` or `--events`; each combination is refused with its reason before anything is written.

In a project whose `expressots.config.ts` has `preview: "v5"` (new in `ExpressoConfig`), `expressots generate` keeps v4's commands, aliases and path forms and writes v5 code: `@controller` and `@GET`…`@DELETE` with schemas in the route's options, `@provideSingleton()` use cases and providers, `inject()` fields, zod DTOs, `createModule([...])`, `@onEvent` handlers and `Guard` objects. `g service` writes a route in a feature folder under `src/`, lists the controller in the feature's module, and adds a new module to `createApp([...])`. The route ends with the resource's name, so `billing/invoice` and `billing/payment` do not share a route. The CLI edits `app.ts` and module files only when it can read them, and prints the lines to add otherwise, or when another module of the same name is already listed. `g middleware` and `g config` are refused in a v5 project, with what to use instead. Projects without `preview` get v4 output, unchanged.
