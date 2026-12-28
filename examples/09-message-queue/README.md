# 09-message-queue

Email jobs in a [BullMQ](https://docs.bullmq.io) queue on Redis, or in memory without one, both behind one provider.

## Run

Node.js 22.9.0 or newer.

```sh
npm install
npm run dev          # http://localhost:3000/api, jobs in memory
```

With Redis:

```sh
docker run --name expressots-redis -p 127.0.0.1:6379:6379 -d redis:7-alpine
REDIS_URL=redis://localhost:6379 npm run dev      # or set it in .env, see .env.example
```

The log says which one runs.

## Try it

```sh
curl -i localhost:3000/api/health                       # 200: "queue" is "redis" or "memory"
curl -i localhost:3000/api/jobs/email -H 'content-type: application/json' \
     -d '{"to":"ada@example.com","subject":"Hello"}'    # 202, and the log shows the email
curl -i localhost:3000/api/jobs/email -H 'content-type: application/json' \
     -d '{"to":"nobody","subject":""}'                  # 400, and nothing is queued
```

## How it works

- **One provider.** The controller calls `QueueProvider.enqueueEmail()` and does not know what is behind it. `bootstrap()` connects before the server listens, `shutdown()` disconnects after the last request.
- **`REDIS_URL` that does not answer stops the start.** Falling back to memory would lose jobs without a word. If Redis goes away later, a request gets a 500 within seconds, and the worker waits for Redis to return. Such a request may still send its email later, so a client that tries again can send it twice.
- **In memory** is for development: jobs run one at a time, are not tried again, and are lost if the process is killed.
- **With Redis**, a failed job is tried 3 times. A job can run twice, for instance when the process is killed in the middle: make yours safe to repeat.
- **The stop** (SIGTERM, Ctrl+C) waits for the running job, then closes the connections. `serve()` gives the whole stop 8 seconds; for longer jobs, set `shutdown: { timeout }`.
- **What goes into a job is checked** by `EmailJobSchema`, and properties it does not list are dropped.
- **The routes are open.** Require a sign-in before you connect a real mail service, or anyone can send email through it: [02-jwt-authentication](../02-jwt-authentication/) shows one.

## Files

| File                               | What it shows                                    |
| ---------------------------------- | ------------------------------------------------ |
| `src/providers/queue.provider.ts`  | The queue, the worker, and the way without Redis |
| `src/providers/mailer.provider.ts` | What a job does: a demo that writes a line       |
| `src/jobs/job.controller.ts`       | The route: 202 with the job's id                 |
| `src/jobs/email-job.dto.ts`        | The schema of a job                              |
| `src/env.ts`                       | `REDIS_URL` and `PORT`                           |
| `test/queue.spec.ts`               | The queue as it is, with a mocked mailer         |

## Tests

`npm test` needs no Redis, and ignores `REDIS_URL`. One more test runs with a Redis of its own, which should be empty:

```sh
TEST_REDIS_URL=redis://localhost:6379 npm test
```

## Next

- [The life cycle: `bootstrap()` and `shutdown()`](https://doc.expresso-ts.com/docs/v5-preview/application#the-life-cycle)
- [Environment variables](https://doc.expresso-ts.com/docs/v5-preview/environment)
