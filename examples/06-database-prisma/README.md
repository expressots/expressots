# 06-database-prisma

Prisma ORM integration with `IBootstrap` / `IShutdown` lifecycle.

## Documentation

- [Database integration](https://doc.expresso-ts.com/docs/guides/database-integration)

## Quick start

Create `.env`, then start PostgreSQL (Docker) with the same password:

```bash
cp .env.example .env
# Give DATABASE_URL a random password of your own
sed -i.bak "s|replace-me@|$(openssl rand -hex 24)@|" .env && rm .env.bak

docker run --name expressots-06-prisma \
  -e POSTGRES_PASSWORD="$(sed -n 's|^DATABASE_URL=.*://postgres:\(.*\)@.*|\1|p' .env)" \
  -e POSTGRES_DB=expressots \
  -p 127.0.0.1:5434:5432 \
  -d postgres:16
```

```bash
npm install
npx prisma migrate dev --name init
npm run dev
```

To use a database of your own, set `DATABASE_URL` in `.env` to its connection string.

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
# Needs the generated client, and no database: builds the application, and
# skips the integration test without DATABASE_URL
npx prisma generate
npm test

# Against the migrated database above
DATABASE_URL="$(grep '^DATABASE_URL=' .env | cut -d= -f2-)" npm run test:integration
```

## The provider

`PrismaProvider` holds the client in a field, `client`, and does not extend `PrismaClient`: the container creates a class only when its base class is `@injectable()` too, and the generated client is not. A repository calls `this.prisma.client.user`.

## Prisma commands

```bash
npx prisma generate
npx prisma migrate dev
npx prisma studio
```
