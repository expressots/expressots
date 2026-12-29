---
"@expressots/core": major
"@expressots/compat": major
"@expressots/adapter-express": major
"@expressots/micro": major
"@expressots/cli": major
---

`@expressots/core` is v5, and v4's API is `@expressots/compat`.

**A v4 application changes three lines in `package.json`, and its imports stay as they are:**

```diff
-  "@expressots/core": "^4.6.0",
-  "@expressots/adapter-express": "^4.6.0",
-  "@expressots/shared": "^4.6.0",
+  "@expressots/core": "npm:@expressots/compat@^5.0.0",
+  "@expressots/adapter-express": "^5.0.0",
+  "@expressots/shared": "^5.0.0",
```

Set `@expressots/cli`, and `@expressots/studio` and `@expressots/studio-agent` where the project has them, to `^5.0.0` too.

- **The first is forgotten:** the compiler names all three at `bootstrap`, `AppContainer`, `CreateModule` and `loadEnvSync`. With types unchecked, calling one or importing `@expressots/adapter-express` throws `EXP1012`. In an ES module Node stops at the name `EXP1012_core_is_not_v4`, and shows the fix beside it.
- **The adapter stays at 4.x:** it brings a second copy of v4's core, and no package manager warns. `@OnEvent` handlers would be lost without a word, so the application does not start, and `expressots check` fails: `EXP4018`.

Code that uses something 5.0.0 removed has to change too: `setEngine()` becomes `this.Middleware.render()`, and `SecurityContext`, which had no effect, goes. The notes of `@expressots/compat` 5.0.0 list what was removed.

What changed in each package:

- **core:** the root is what `@expressots/core/next` was, and `/next` stays as the same module. `createTestApp()` for v5 is in `/testing`. `/di`, `/render`, `/path-resolver` and the dependency on `reflect-metadata` are gone; `@expressots/micro` is the only dependency.
- **compat:** has the API of `@expressots/core` 4.x without the exports and options that had no effect, and `/next` for v5 in the same project.
- **adapter-express:** takes `@expressots/core` as a peer dependency. List it in your `package.json`.
- **cli:** `expressots check` works with core 4.x, compat and v5, and reports `EXP4018` before it starts the application.
- **All of them need Node.js 22 or newer.**
