---
"@expressots/cli": patch
---

`test:coverage` works in a new Cloudflare project. The script stopped with "Cannot find dependency '@vitest/coverage-v8'", because the project did not declare a coverage package. It now declares `@vitest/coverage-istanbul`, in the version of its `vitest`, and `vitest.config.mts` selects it and reports every file in `src/`. V8 coverage does not work inside workerd: it stops with `No such module "node:inspector/promises"`.

In a project you already have, install `@vitest/coverage-istanbul` as a development dependency, in the version of `vitest`, and add this to the object in `vitest.config.mts`:

```ts
test: {
    coverage: { provider: "istanbul", include: ["src/**/*.ts"] },
},
```
