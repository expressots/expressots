# ExpressoTS Examples

<div align="center">
  <a href="https://expresso-ts.com">
    <img src="./expressots.png" alt="ExpressoTS" width="120">
  </a>

  <h1>ExpressoTS Examples</h1>

  <p>Focused, runnable examples for common backend patterns with ExpressoTS.</p>
</div>

---

## Catalog

**[CATALOG.md](./CATALOG.md)** lists the 16 examples, each with its topic and documentation. All are written for ExpressoTS v5. The v4 versions of 01 to 15 are on the branch [`4.x`](https://github.com/expressots/expressots/tree/4.x/examples).

## Requirements

- Node.js `>= 22.9.0`; 15 has Studio and needs `>= 22.15.0`
- npm (or pnpm/yarn)
- Optional: Docker for Postgres, Redis, and compose-based examples

## Quick start

The `package.json` of each example pins the `@expressots/*` release it runs on, and every release updates it.

```bash
git clone https://github.com/expressots/expressots.git
cd expressots/examples/01-starter-api
npm install
cp .env.example .env
npm run dev
```

Some examples need more, such as a database: see the README of each.

## Test all examples

In this folder:

```bash
./scripts/test-all.sh
```

It leaves out the tests that need a database.

## Documentation

- [doc.expresso-ts.com](https://doc.expresso-ts.com)
- [Overview of v5](https://doc.expresso-ts.com/docs/framework/overview), with [a complete application](https://doc.expresso-ts.com/docs/framework/overview#a-complete-application)
- [Example projects](https://doc.expresso-ts.com/docs/guides/example-projects): all 16, each with the page that explains it

## License

MIT — see [LICENSE](./LICENSE.md).
