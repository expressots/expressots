# 10-redis-cache

Redis-backed cache provider with an in-memory fallback when `REDIS_URL` is unset.

## Quick start

```bash
npm install
cp .env.example .env
npm run dev
```

Store and read cache entries:

```bash
curl -X POST http://localhost:3000/api/cache/session \
  -H "Content-Type: application/json" \
  -d '{"value":"abc123","ttlSeconds":300}'

curl http://localhost:3000/api/cache/session
curl http://localhost:3000/api/health
```

`value` is a string, and `ttlSeconds` a whole number above 0, or left out: the entry then stays. Any other body answers 400.

With Redis, set `REDIS_URL=redis://localhost:6379` in `.env`.

## Tests

```bash
npm test
```

The tests ignore `REDIS_URL`. One more test runs when you name a Redis for it, best an empty one:

```bash
TEST_REDIS_URL=redis://localhost:6379 npm test
```

## Related examples

| Example                                    | Topic                       |
| ------------------------------------------ | --------------------------- |
| [09-message-queue](../09-message-queue/)   | BullMQ jobs                 |
| [12-docker-compose](../12-docker-compose/) | Postgres + Redis via Docker |
