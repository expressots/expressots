---
"@expressots/cli": minor
"@expressots/core": minor
---

`app.describe({ schemas: jsonSchemaOf })`, with the new `jsonSchemaOf` of `@expressots/core/next`, adds to each route the JSON Schema of its `body`, `params`, `query` and `headers`, from the schema's own Standard JSON Schema support (zod 4.6 has it), as the route accepts them. `"x-incomplete"` marks what JSON Schema cannot say, such as a `refine()`, or a schema that has no JSON Schema. `describe()` without the option is unchanged, and a Worker that does not import `jsonSchemaOf` does not carry it.

`expressots openapi` in a v5 preview project writes an OpenAPI 3.1 document from that description, without `@expressots/studio`: paths, parameters, bodies, declared statuses, the problem documents of 400, 401 and 403, and which routes are open. It never writes a role name, and stops when a schema holds a secret from the environment. `--fail-on-drift` names each route that changed. `--app` names the file that exports the application; `--src`, `--global-prefix` and `--api-version` are refused there. v4 projects keep v4's behaviour.
