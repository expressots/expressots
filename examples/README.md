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

The `package.json` of each example pins the `@expressots/*` release it runs on, and every release updates it. **The examples need 5.0.0, which is not on npm yet**: until then, `npm install` in an example gets a 4.6 release, and the application does not start.

Until 5.0.0, run a copy of an example with packages built from your checkout. This needs [pnpm](https://pnpm.io/installation):

```bash
git clone https://github.com/expressots/expressots.git
cd expressots
pnpm install
cp -r examples/01-starter-api ../starter-api
pnpm pack:local --link ../starter-api
cd ../starter-api
cp .env.example .env
npm run dev
```

From 5.0.0 on, npm is enough:

```bash
git clone https://github.com/expressots/expressots.git
cd expressots/examples/01-starter-api
npm install
cp .env.example .env
npm run dev
```

Some examples need more, such as a database: see the README of each. 16 needs `@expressots/auth`, which is not on npm yet: [its README](./16-oauth-sign-in/README.md) says how to run it from a checkout.

## Test all examples

From 5.0.0 on, in this folder:

```bash
./scripts/test-all.sh
```

It leaves out the tests that need a database, and example 16 while that is not installed.

## Documentation

- [doc.expresso-ts.com](https://doc.expresso-ts.com)
- [Overview of v5](https://doc.expresso-ts.com/docs/framework/overview), with [a complete application](https://doc.expresso-ts.com/docs/framework/overview#a-complete-application)
- [Example projects](https://doc.expresso-ts.com/docs/guides/example-projects): all 16, each with the page that explains it

## License

MIT — see [LICENSE](./LICENSE.md).
