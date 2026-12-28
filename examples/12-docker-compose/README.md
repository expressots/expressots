# 12-docker-compose

PostgreSQL, Redis and the application with Docker Compose, the application in an image of its own.

## Run

```bash
npm install      # writes package-lock.json, which the image needs
echo "DB_PASSWORD=$(openssl rand -hex 24)" > .env
docker compose up --build --wait
```

To work on the application, run only the two services in Docker:

```bash
docker compose stop app
docker compose up -d --wait postgres redis
npm run dev
```

`docker compose down -v` stops everything and deletes the data.

## Try it

```bash
curl -i localhost:3000/api            # 200
curl -i localhost:3000/api/health     # 200: PostgreSQL and Redis answer
docker compose stop postgres
curl -i localhost:3000/api/health     # 503, and not why
docker compose start postgres
curl -i localhost:3000/api/health     # 200 again, after a few seconds
```

The routes are open. [02-jwt-authentication](../02-jwt-authentication/) shows a sign-in.

## How it works

- Compose starts the application when the health checks of PostgreSQL and Redis pass. Its `bootstrap()` methods then connect, before it listens.
- Inside the network of Compose a service is reached by its name: `DB_HOST` is `postgres` there, and `localhost` with `npm run dev`.
- Every port is bound to `127.0.0.1`: Docker would open it to the network otherwise, past most firewalls.
- `DB_PASSWORD` comes from `.env`, which Compose reads. `.dockerignore` keeps the file out of the image. PostgreSQL takes the password when it makes the database: after a change, run `docker compose down -v`.
- The application connects as `postgres`, the superuser of PostgreSQL, to keep the example short. In a real deployment, give it a role of its own (`DB_USER`) with only the rights it needs.
- The image runs as the user `node`, and `CMD` starts node without a shell. So `docker compose stop` sends SIGTERM to the application, which finishes its requests and closes its connections.

## Files

| File                                 | What it shows                                           |
| ------------------------------------ | ------------------------------------------------------- |
| `docker-compose.yml`                 | The three services, their health checks and order       |
| `Dockerfile`, `.dockerignore`        | Build in one stage, run in another without npm          |
| `src/env.ts`                         | The settings; the defaults reach Compose from outside   |
| `src/providers/postgres.provider.ts` | A pool that outlives a lost database, closed at the end |
| `src/providers/redis.provider.ts`    | The same for Redis                                      |
| `src/app.controller.ts`              | The health check: 200 or 503                            |

`expressots containerize` writes a Dockerfile and a Compose file for a project of your own.

## Tests

```bash
npm test      # needs no Docker and no database
```

They make a random `DB_PASSWORD` for each run. `npm run check` checks the wiring without a server, with the value in `.env`.

## Next

- [Start and stop](https://doc.expresso-ts.com/docs/v5-preview/application#stopping)
- [Environment variables](https://doc.expresso-ts.com/docs/v5-preview/environment)
- [10-redis-cache](../10-redis-cache/): what to do with the Redis
