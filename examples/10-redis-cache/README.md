# 10-redis-cache

This example uses [`@expressots/cache`](../../packages/cache/) to store entries in Redis, or in memory when `REDIS_URL` is unset.

## Run

The example depends on the local cache package. Build it and its dependencies from the repository root first.

```bash
pnpm install
pnpm --filter "@expressots/cache..." build
cd examples/10-redis-cache
npm install
npm run dev      # http://localhost:3000/api
```

The example's `.npmrc` tells npm to install a copy of the built package so that the provider and the application share the same `@expressots/core` instance. After rebuilding the package, remove the old copy at `node_modules/@expressots/cache` in the example and run `npm install` again.

To use Redis, stop the server and restart it with `REDIS_URL` set.

```bash
docker run --rm -d --name cache -p 127.0.0.1:6379:6379 redis:7-alpine
echo 'REDIS_URL=redis://localhost:6379' > .env
npm run dev
```

## Try it

```bash
curl -i localhost:3000/api/cache/session                    # 404: nothing stored yet
curl -i localhost:3000/api/cache/session \
  -H 'content-type: application/json' \
  -d '{"value":"abc123","ttlSeconds":300}'                  # 201
curl -i localhost:3000/api/cache/session                    # 200, with the value
curl -i localhost:3000/api/cache/session \
  -H 'content-type: application/json' \
  -d '{"value":"abc123","ttlSeconds":0}'                    # 400: names ttlSeconds
curl -i localhost:3000/api/health                           # 200, with the cache's mode
```

The routes are open: anyone who reaches them reads and writes the cache. [02-jwt-authentication](../02-jwt-authentication/) shows a sign-in.

## How it works

- The application binds `CACHE_OPTIONS` in `createModule()`. Both controllers inject the same `CacheProvider` singleton. The framework calls `bootstrap()` before listening and `shutdown()` when the application stops.
- If Redis is unreachable or refuses the configured database at startup, the application refuses to start. If Redis later disconnects or stays silent for two seconds, `/api/health` reports `degraded` with HTTP 200 and the cache routes return 503. The client reconnects automatically. The application logs one line per outage and one on recovery through `onRedisStatus`.
- The controller maps `CACHE_UNAVAILABLE` to 503. Other errors, such as Redis rejecting a command, reach the framework's 500 handler.
- A key can have up to 100 characters and a value up to 10,000. Entries expire after five minutes by default, with a maximum lifetime of one day. The controller converts `ttlSeconds` to milliseconds before calling `set()`. A missing or expired entry returns `undefined` from `get()` and 404 from the route.
- The memory cache holds 1,000 entries and evicts the least recently used entry when full. For Redis, configure `maxmemory` and `maxmemory-policy`.
- The package stores JSON in the `10-redis-cache` namespace. Entries written by the old example under `cache:` remain separate and expire on their original schedule.

## Files

| File                            | What it shows                                   |
| ------------------------------- | ----------------------------------------------- |
| `src/app.module.ts`             | Cache driver, namespace, capacity and timeout   |
| `src/app.controller.ts`         | Cache mode and health check                     |
| `src/cache/cache.dto.ts`        | The limits for key, value and lifetime          |
| `src/cache/cache.controller.ts` | The two routes                                  |
| `src/env.ts`                    | `REDIS_URL`, optional, checked when it is set   |
| `test/cache.spec.ts`            | The same application in memory and with a Redis |

## Tests

```bash
npm test                                             # needs no Redis
TEST_REDIS_URL=redis://localhost:6379 npm test       # one more test, with Redis
```

## Next

- [The life cycle of a provider](https://doc.expresso-ts.com/docs/framework/application#the-life-cycle)
- [Environment variables](https://doc.expresso-ts.com/docs/framework/environment)
- [12-docker-compose](../12-docker-compose/): Redis and PostgreSQL with Compose
