---
"@expressots/core": major
"@expressots/compat": major
"@expressots/adapter-express": major
"@expressots/micro": major
"@expressots/shared": major
"@expressots/cli": major
"@expressots/studio": major
"@expressots/studio-agent": major
"@expressots/boost-ts": major
---

`@expressots/core` is v5, and v4's API is `@expressots/compat`.

**A v4 application changes one line in `package.json`, and no import:**

```diff
-  "@expressots/core": "^4.6.0",
+  "@expressots/core": "npm:@expressots/compat@^5.0.0",
```

Move `@expressots/adapter-express` and `@expressots/shared` to 5.x in the same step. A project that forgets the line reads it from the compiler, at `bootstrap`, `AppContainer`, `CreateModule` and `loadEnvSync`; calling one throws `EXP1012`.

- **core:** the root is what `@expressots/core/next` was, and `/next` stays as the same module. `createTestApp()` for v5 is in `/testing`. `/di`, `/render`, `/path-resolver` and the dependency on `reflect-metadata` are gone; `@expressots/micro` is the only dependency.
- **compat:** has everything `@expressots/core` 4.x had, and `/next` for v5 in the same project. `/v5-shared` is gone.
- **adapter-express:** takes `@expressots/core` as a peer dependency. List it in your `package.json`.
- **cli:** `expressots check` works with core 4.x, compat and v5.
- **All packages need Node.js 22 or newer.**
