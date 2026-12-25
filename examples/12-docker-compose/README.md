# 12-docker-compose

Local Postgres and Redis via Docker Compose, with a Postgres-backed health check.

## Quick start

Create `.env`, then start the infrastructure (Compose reads `DB_PASSWORD` from the same file):

```bash
cp .env.example .env
# Give DB_PASSWORD a random value of your own
sed -i.bak "s|^DB_PASSWORD=.*|DB_PASSWORD=$(openssl rand -hex 24)|" .env && rm .env.bak
docker compose up -d
```

Postgres and Redis listen on this machine only (`127.0.0.1`).

Run the API locally against the compose services:

```bash
npm install
npm run dev
```

Check health (expects `ok` when Postgres is reachable):

```bash
curl http://localhost:3000/api/health
```

## Docker image

With the compose services up, build the image and run the API container on their network, where Postgres is reached by its service name:

```bash
docker build -t expressots-docker-compose .
docker run --rm -p 3000:3000 \
  --network expressots-docker-compose \
  -e DB_HOST=postgres \
  -e DB_PORT=5432 \
  -e DB_NAME=expressots \
  -e DB_USER=postgres \
  -e DB_PASSWORD="$(grep '^DB_PASSWORD=' .env | cut -d= -f2-)" \
  expressots-docker-compose
```

## Environment

| Variable      | Default      | Description                                       |
| ------------- | ------------ | ------------------------------------------------- |
| `DB_HOST`     | _(unset)_    | `localhost`; `postgres` for the API container     |
| `DB_PORT`     | `5432`       | Postgres port                                     |
| `DB_NAME`     | `expressots` | Database name                                     |
| `DB_USER`     | `postgres`   | Database user                                     |
| `DB_PASSWORD` | _(none)_     | Database password; required when `DB_HOST` is set |
| `REDIS_URL`   | _(unset)_    | Optional Redis URL for other examples             |

## Tests

```bash
npm test
```

Tests run without Docker and without a database, also when `DB_HOST` is set, and expect a degraded health response.

## Related examples

| Example                                          | Topic             |
| ------------------------------------------------ | ----------------- |
| [05-database-postgres](../05-database-postgres/) | Postgres patterns |
| [09-message-queue](../09-message-queue/)         | BullMQ + Redis    |
| [10-redis-cache](../10-redis-cache/)             | Redis cache       |
