# 05-database-postgres

PostgreSQL integration with `IBootstrap` / `IShutdown` lifecycle and raw SQL repositories.

## Documentation

- [Database integration](https://doc.expresso-ts.com/docs/guides/database-integration)

## Quick start

Create `.env`, then start PostgreSQL (Docker) with the same password:

```bash
cp .env.example .env
# Give DB_PASSWORD a random value of your own
sed -i.bak "s|^DB_PASSWORD=.*|DB_PASSWORD=$(openssl rand -hex 24)|" .env && rm .env.bak

docker run --name expressots-05-postgres \
  -e POSTGRES_PASSWORD="$(grep '^DB_PASSWORD=' .env | cut -d= -f2-)" \
  -e POSTGRES_DB=expressots \
  -p 127.0.0.1:5433:5432 \
  -d postgres:16
```

```bash
npm install
npm run dev
```

The application refuses to start without `DB_PASSWORD`.

### Try it

```bash
curl -s -X POST http://localhost:3000/api/users \
  -H 'Content-Type: application/json' \
  -d '{"email":"alice@example.com","name":"Alice"}'

curl -s http://localhost:3000/api/users
```

`POST /api/users` takes the fields of `CreateUserSchema` and removes any other. A body that breaks the schema answers 400 with the errors. An email that exists already answers 409: the repository reads it from the unique violation of the database, so of two requests sent together one gets the address.

## Tests

```bash
# Without a database: the tests of the connection skip
npm test

# Against the local postgres instance above
DB_PASSWORD="$(grep '^DB_PASSWORD=' .env | cut -d= -f2-)" npm run test:integration
```

`test:integration` needs `DB_PASSWORD`, and skips when the database connection fails.
