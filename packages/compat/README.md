<div align="center">
  <a href="https://expresso-ts.com">
    <img src="https://raw.githubusercontent.com/expressots/expressots/main/packages/core/media/expressots.png" alt="ExpressoTS" width="120">
  </a>

  <h1>@expressots/compat</h1>

  <p>The v4 API of ExpressoTS: containers, controllers, providers, middleware, lifecycle and testing, unchanged.</p>
</div>

---

## Do I need it?

- **With `@expressots/core` 4.x: no.** Core depends on this package and offers all of it under its own name. Keep `@expressots/core` in your `package.json` and in your imports.
- **For a new project: no.** Use `@expressots/core`; its v5 API is at `@expressots/core/next` today and becomes its root in 5.0.
- **For a v4 application, once `@expressots/core` 5.0 is out: yes.** Change one line in `package.json`, and no import:

```json
{
  "dependencies": {
    "@expressots/core": "npm:@expressots/compat@^5.0.0"
  }
}
```

`@expressots/adapter-express` keeps its name.

## Entries

| Entry                              | Holds                                           |
| ---------------------------------- | ----------------------------------------------- |
| `@expressots/compat`               | What `@expressots/core` 4.x exports at its root |
| `@expressots/compat/testing`       | `createTestApp()`, mocks, assertions            |
| `@expressots/compat/di`            | The container and its decorators                |
| `@expressots/compat/render`        | View engines                                    |
| `@expressots/compat/path-resolver` | Path aliases at run time                        |

`@expressots/compat/v5-shared` is not public: core 4.x takes `FrameworkError` from it, and 5.0 removes it.

`llms.txt` in this package describes the API for coding agents.

## Documentation

Guides and API reference: **[doc.expresso-ts.com](https://doc.expresso-ts.com)**.

## License

MIT. See [LICENSE](./LICENSE.md).
