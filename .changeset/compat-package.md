---
"@expressots/compat": minor
"@expressots/core": minor
---

v4's core lives in a new package, `@expressots/compat`. `@expressots/core` depends on it and exports the same names from the same entries, so an application changes nothing.

- `@expressots/compat` has the entries `.`, `/testing`, `/di`, `/render` and `/path-resolver`. Do not install it yet: in 5.0, when `@expressots/core` becomes v5, a v4 application takes it with one line in `package.json`, `"@expressots/core": "npm:@expressots/compat@^5.0.0"`.
- A class or function is the same object under both names: one container, one set of registries, and `instanceof` holds.
- `reflect-metadata` and `@expressots/shared` now come through compat and are no longer direct dependencies of core. An application whose own files import `reflect-metadata` should list it, as before.
