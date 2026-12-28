# 10-redis-cache

A cache provider that keeps its entries in Redis, or in memory when `REDIS_URL` is not set.

## Run

```bash
npm install
npm run dev      # http://localhost:3000/api, logs "Cache: in memory, …"
```

With Redis:

```bash
docker run --rm -d --name cache -p 127.0.0.1:6379:6379 redis:7-alpine
echo 'REDIS_URL=redis://localhost:6379' > .env
npm run dev      # logs "Cache: Redis"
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

- `bootstrap()` connects before the application listens, `shutdown()` closes the connection when it stops.
- With a `REDIS_URL` that does not answer, the application does not start: it never falls back to memory, where each instance would have a cache of its own.
- When Redis goes away later, or is silent for 2 seconds, `/api/health` says `degraded` and the cache routes answer 503. The client reconnects by itself. The log has one line for the loss and one for the return, however many requests come in between.
- An error that Redis itself answers with, such as a wrong command, stays a 500 with its entry in the log.
- What a caller stores has limits: a key of 100 characters, a value of 10,000, a lifetime of a day (five minutes when left out).
- The memory holds 1000 entries and then drops the oldest. For Redis, set `maxmemory` and `maxmemory-policy`.

## Files

| File                              | What it shows                                   |
| --------------------------------- | ----------------------------------------------- |
| `src/providers/cache.provider.ts` | The cache: connect, close, get, set, ping       |
| `src/cache/cache.dto.ts`          | The limits for key, value and lifetime          |
| `src/cache/cache.controller.ts`   | The two routes                                  |
| `src/env.ts`                      | `REDIS_URL`, optional, checked when it is set   |
| `test/cache.spec.ts`              | The same application in memory and with a Redis |

## Tests

```bash
npm test                                             # needs no Redis
TEST_REDIS_URL=redis://localhost:6379 npm test       # one more test, with Redis
```

## Next

- [The life cycle of a provider](https://doc.expresso-ts.com/docs/v5-preview/application#the-life-cycle)
- [Environment variables](https://doc.expresso-ts.com/docs/v5-preview/environment)
- [12-docker-compose](../12-docker-compose/): Redis and PostgreSQL with Compose
