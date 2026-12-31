<div align="center">
  <a href="https://expresso-ts.com">
    <img src="https://raw.githubusercontent.com/expressots/expressots/main/packages/core/media/expressots.png" alt="ExpressoTS" width="120">
  </a>

  <h1>@expressots/compat</h1>

  <p>The v4 API of ExpressoTS: containers, controllers, providers, middleware, lifecycle and testing, unchanged.</p>
</div>

---

## Do I need it?

- **For a v4 application that moves to 5.x: yes.** Change `package.json`, and no import:

```json
{
  "dependencies": {
    "@expressots/core": "npm:@expressots/compat@^5.0.0",
    "@expressots/adapter-express": "^5.0.0",
    "@expressots/shared": "^5.0.0"
  }
}
```

- **For a new project: no.** Use `@expressots/core`, which is v5.
- **With `@expressots/core` 4.x: no.** It has all of this under its own name.

Where the project has `@expressots/cli`, `@expressots/studio` or `@expressots/studio-agent`, in `devDependencies` or elsewhere, set them to `^5.0.0` too: `upgrade --write` of an older CLI writes a `package.json` that does not build with 5.0.

Then run `npm install`, or your package manager's own command, in the project as it is: `node_modules` and the lock file can stay. Where `@expressots/core` 5 itself is installed already, a plain `npm install` keeps it: use `npm install @expressots/core@npm:@expressots/compat@5`. Only a release candidate, such as `5.0.0-rc.1`, needs more with npm: set every `@expressots/*` package of the project to it, and run `npm install --legacy-peer-deps` once. Without that npm stops with `ERESOLVE`, because the installed `@expressots/studio-agent` 4 accepts 5.0.0 and none of its candidates. Every later `npm install` and `npm ci` is a plain one.

It needs Node.js 22 or newer. Change the three together: there has to be one container and one set of decorators. An adapter below 5 depends on a core 4 of its own, which npm, pnpm, Yarn and Bun install beside this package without a warning. The application then does not start (`EXP4018`), and `npx expressots check` says the same.

## Entries

With the lines above, `@expressots/core/…` is the name to import.

| Entry                              | Holds                                                                                   |
| ---------------------------------- | --------------------------------------------------------------------------------------- |
| `@expressots/compat`               | What `@expressots/core` 4.x exports at its root                                         |
| `@expressots/compat/testing`       | `createTestApp()` for v4 and v5 applications, mocks, assertions                         |
| `@expressots/compat/di`            | The container and its decorators                                                        |
| `@expressots/compat/render`        | View engines                                                                            |
| `@expressots/compat/path-resolver` | Path aliases at run time                                                                |
| `@expressots/compat/next`          | v5, for a project that moves one module at a time. It is the root of `@expressots/core` |

`llms.txt` in this package describes the API for coding agents.

## Behaviour to know

- **Middleware.** Everything given to `this.Middleware.add()` runs, in that order, also two functions of one name, two instances of one class or two entries for one path; the second is listed as `name (2)`. The very same function or instance runs once for a path. A body is read once, so a second upload handler of multer without a path, or for the same path, is skipped. One for every path and one for a path both stay, and the first reads the uploads: use one, or give each a path of its own. `parse()`, `security()` and the other built-in ones are added once: a second call has no effect and a warning names the fix.
- **XML answers.** Each character that an XML name cannot have becomes `_`, and a name that cannot begin that way gets `_` in front: `unit price` is `<unit_price>`, `2nd` is `<_2nd>`.
- **Bodies that are refused.** With `setErrorHandler()`, a body that is broken gets 400 and one that is too large 413, with and without `problemJson`. In 4.x it was 500 without it. The answer has a fixed text for each reason and nothing else of the error, also for a body that cannot be decompressed or that `verify` refuses. The reason is one line in the log. To choose the answer, throw an `AppError` in `verify`; any other error gets the fixed text, also one made with `http-errors`.
- **Single-page applications.** With `this.Middleware.static({ path, spa: true })` the index file answers GET and HEAD requests that accept HTML, below `prefix`, when neither a file nor a route does. Anything else gets the 404, also a client that prefers JSON, as axios does. In 4.x the index file came before the routes and answered every request that no file matched.
- **A body that was not sent** is validated like `{}`: the 400 names the missing fields, and a DTO whose properties are all optional passes.
- **Guards.** `@RequireRoles()`, `RequirePermission()`, `RequireResourceOwner()` and `RequirePolicy()` answer a caller that they refuse with 401 and `WWW-Authenticate` when it is not authenticated, and with 403 when it is. In 4.x both got 403.

## Documentation

Guides and API reference: **[doc.expresso-ts.com](https://doc.expresso-ts.com)**.

## License

MIT. See [LICENSE](./LICENSE.md).
