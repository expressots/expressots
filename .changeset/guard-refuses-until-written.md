---
"@expressots/cli": patch
---

- `expressots g guard` writes a guard for `@UseGuards()` that refuses every request until you write its check: `implements IGuard`, with `canActivate(context: GuardContext)`. In a v5 project `check()` does the same.
- `expressots new ./api` and `new apps/api` name the package `api`, so Yarn 1 installs it. What npm refuses in a name is replaced: `My App` keeps its folder and is the package `my-app`. A scope stays, as in `@acme/api`. When no name can be made, nothing is created and the message names the fix.
- The name typed at the prompt of `expressots new` is the one in `package.json`, with `--directory` too.
