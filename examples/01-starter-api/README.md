# 01-starter-api

The smallest useful ExpressoTS v5 application: one controller, a health check, a server and tests.

## Run

Node.js 22.9.0 or newer.

```bash
npm install
cp .env.example .env
npm run dev
```

## Try it

```bash
curl -i http://localhost:3000/api/        # 200, a welcome
curl -i http://localhost:3000/api/health  # 200, {"status":"ok","uptime":…}
```

## Files

| File                    | What it does                                               |
| ----------------------- | ---------------------------------------------------------- |
| `src/app.controller.ts` | The two routes. `public: true` opens a route to everyone   |
| `src/app.ts`            | `createApp()`: the modules, the prefix, the secure headers |
| `src/main.ts`           | Starts the server                                          |
| `test/app.spec.ts`      | Sends requests to the application, without a server        |

## Tests

```bash
npm test
```

## Next

- Documentation: [overview of v5](https://doc.expresso-ts.com/docs/v5-preview/overview), [routes](https://doc.expresso-ts.com/docs/v5-preview/routes), [testing](https://doc.expresso-ts.com/docs/v5-preview/testing)
- [02-jwt-authentication](../02-jwt-authentication/): who is calling
- [03-authorization-rbac](../03-authorization-rbac/): what a caller may do
