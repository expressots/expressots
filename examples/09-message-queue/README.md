# 09-message-queue

BullMQ email queue with Redis, plus an in-memory fallback when `REDIS_URL` is unset.

## Quick start

```bash
npm install
cp .env.example .env
npm run dev
```

Without `REDIS_URL`, or when Redis does not answer at the start, jobs run through the in-memory fallback (ideal for local dev and tests).

With Redis:

```bash
# Or set REDIS_URL in .env
docker run --name expressots-redis -p 127.0.0.1:6379:6379 -d redis:7-alpine
REDIS_URL=redis://localhost:6379 npm run dev
```

Enqueue an email job:

```bash
curl -X POST http://localhost:3000/api/jobs/email \
  -H "Content-Type: application/json" \
  -d '{"to":"user@example.com","subject":"Hello","body":"Queued message"}'
```

A body that breaks `EmailJobSchema` answers 400, and nothing is queued.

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
| [08-events](../08-events/)                 | Domain events               |
| [10-redis-cache](../10-redis-cache/)       | Redis cache                 |
| [12-docker-compose](../12-docker-compose/) | Postgres + Redis via Docker |
