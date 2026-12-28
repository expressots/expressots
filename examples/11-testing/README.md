# 11-testing

Tests to copy from: a service on its own, the whole application in process, and parts of it replaced.

## Run

```bash
npm install
echo "API_TOKEN=$(openssl rand -hex 32)" > .env
npm run dev      # http://localhost:3000/api
```

## Try it

```bash
set -a; . ./.env; set +a
curl -i 'localhost:3000/api/calculator/add?a=2&b=3'         # 200: public
curl -i 'localhost:3000/api/calculator/add?a=two&b=3'       # 400: names a
curl -i -X POST localhost:3000/api/history                  # 401: needs a caller
curl -i localhost:3000/api/history \
  -H "authorization: Bearer $API_TOKEN" \
  -H 'content-type: application/json' \
  -d '{"operation":"divide","a":9,"b":3}'                   # 201
curl -i -X DELETE localhost:3000/api/history \
  -H "authorization: Bearer $API_TOKEN"                     # 403: for an admin
```

## How it works

- `createTestApp(app)` starts a copy of the application with instances of its own, and answers in process: no server, no port. `cleanup()` stops it.
- `.execute()` sends the request. Without it nothing is sent, and no `expectStatus()` is checked.
- `mockProviders` replaces a provider by its class or token. The real one is not made: a test needs no database.
- To be signed in, send a token with `.auth(token)`, or replace the authenticator: then a test chooses the name and the roles.
- `src/env.ts` reads the variables when a test imports the application. To change one, replace `ENV`; the option `env` of `createTestApp()` comes too late for it. `jest.config.ts` sets the secret for all tests, new for each run.
- No test measures time: that fails on a slow machine. For a load test, run a tool such as `npx autocannon` against `npm run build && npm run prod`.

## Files

| File                             | What it shows                                                             |
| -------------------------------- | ------------------------------------------------------------------------- |
| `test/unit/calculator.spec.ts`   | A service, with no application                                            |
| `test/integration/api.spec.ts`   | Statuses, bodies, refusals, 100 requests at once, which routes are public |
| `test/integration/mocks.spec.ts` | A repository, the caller and a variable replaced                          |
| `jest.config.ts`                 | ts-jest with type checking, and the secret for the tests                  |
| `src/calculator/`                | What is tested: public routes, routes with guards, a service              |

## Tests

```bash
npm test                 # all tests
npx jest test/unit       # one folder
npx jest --watchAll
```

They make a random `API_TOKEN` for each run. `npm run check` checks the wiring without a server, with the value in `.env`.

## Next

- [Testing](https://doc.expresso-ts.com/docs/v5-preview/testing)
- [Guards](https://doc.expresso-ts.com/docs/v5-preview/guards)
- [Environment variables in a test](https://doc.expresso-ts.com/docs/v5-preview/environment#in-a-test)
