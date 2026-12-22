---
"@expressots/core": minor
---

`defineEnv(schema)` in `@expressots/core/next` checks the environment variables a v5 application needs and returns them typed: `export const env = defineEnv(z.object({ DATABASE_URL: z.url(), PORT: z.coerce.number().default(3000) }))`. The schema is any synchronous Standard Schema.

- A missing or wrong variable stops the start with a new code, EXP4008, which names every one at once and where to set it. No value is ever shown, nor the schema's own messages or an error it threw, since they can repeat one.
- An empty variable (`PORT=`) counts as missing, so the schema's default applies.
- It reads `process.env`; on Workers, pass the bindings as the second argument. `.env` files are read by Node's `--env-file-if-exists`.
- To inject it, use what exists: `token<typeof env>("ENV")` and `{ provide: ENV, useValue: env }`, which a test replaces with `mockProviders`.

An application that does not call it carries none of it.
