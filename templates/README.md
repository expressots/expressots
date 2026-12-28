<div align="center">
  <a href="https://expresso-ts.com">
    <img src="https://raw.githubusercontent.com/expressots/expressots/main/packages/core/media/expressots.png" alt="ExpressoTS" width="120">
  </a>

  <h1>ExpressoTS Templates</h1>

  <p>The projects that <code>expressots new</code> and <code>expressots create</code> copy.</p>

  <p>
    <a href="https://github.com/expressots/templates/blob/main/LICENSE.md"><img src="https://img.shields.io/github/license/expressots/templates?style=flat-square&color=181717" alt="License"></a>
    <a href="https://discord.com/invite/PyPJfGK"><img src="https://img.shields.io/badge/Discord-join-5865F2?style=flat-square&logo=discord&logoColor=white" alt="Discord"></a>
    <a href="https://github.com/expressots/expressots/actions"><img src="https://img.shields.io/github/actions/workflow/status/expressots/expressots/ci.yml?branch=main&style=flat-square&logo=github&label=build" alt="Build"></a>
  </p>

  <p>
    <a href="https://doc.expresso-ts.com">Documentation</a> ·
    <a href="https://doc.expresso-ts.com/docs/cli/overview">CLI Reference</a> ·
    <a href="https://github.com/orgs/expressots/projects/5">Project Board</a> ·
    <a href="https://discord.com/invite/PyPJfGK">Community</a>
  </p>
</div>

---

## What This Repo Does

Five folders are projects that `expressots new` and `expressots create` copy with [degit](https://github.com/Rich-Harris/degit). The CLI takes them at the tag of its own version, such as `v5.0.0`.

| Folder                     | Purpose                                                                                       |
| -------------------------- | --------------------------------------------------------------------------------------------- |
| `starter/`                 | What `expressots new` writes: a v5 application.                                               |
| `application/`             | With `--compat`: v4 REST API starter (opinionated layout, lifecycle hooks, tests).            |
| `application-with-events/` | Same as `application`, plus the type-safe Event Bus wired in with a sample event and handler. |
| `micro/`                   | Single-file micro API using `micro()` from `@expressots/adapter-express`.                     |
| `provider/`                | Library scaffold for building reusable DI providers, installed in apps with `expressots add`. |

In a clone of `expressots/expressots`, use the scaffolds of the branch `4.x` until 5.0.0 is on npm: `git clone --branch 4.x https://github.com/expressots/expressots.git`. Those on its `main` name `@expressots/compat`, a package of 5.0.0, and do not install yet.

You can also fetch a scaffold directly without the CLI:

```bash
npx degit expressots/templates/application my-app
```

`github-issue-templates/` and `repo-readmes/` hold files for the repositories of the organization.

## For Contributors

1. Fork this repository
2. Edit a template
3. Try it: `EXPRESSOTS_TEMPLATE_REF=<branch> expressots new my-app` copies from a branch of `expressots/templates`
4. Submit a pull request

## Documentation

For guides, API reference, architecture patterns, and examples visit **[doc.expresso-ts.com](https://doc.expresso-ts.com)**.

## Contributing

Welcome to the ExpressoTS community. See the [Contributing Guide](https://github.com/expressots/expressots/blob/main/CONTRIBUTING.md) for how to get involved.

## Support the project

- [GitHub Sponsors](https://github.com/sponsors/expressots)
- [Star the organization](https://github.com/expressots) on GitHub
- [Discord](https://discord.com/invite/PyPJfGK)
- [Report an issue](https://github.com/expressots/templates/issues)

## License

MIT. See [LICENSE](./LICENSE.md).
