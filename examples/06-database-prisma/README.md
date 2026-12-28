# 06-database-prisma

PostgreSQL with [Prisma](https://www.prisma.io/docs/orm): one client for the application, connected at the start and disconnected at the stop.

## Run

Node.js 22.9.0 or newer.

Create `.env` with a random password, and start PostgreSQL with the same one:

```bash
cp .env.example .env
sed -i.bak "s|replace-me@|$(openssl rand -hex 24)@|" .env && rm .env.bak

docker run --name expressots-06-prisma \
  -e POSTGRES_PASSWORD="$(sed -n 's|^DATABASE_URL=.*://postgres:\(.*\)@.*|\1|p' .env)" \
  -e POSTGRES_DB=expressots \
  -p 127.0.0.1:5434:5432 \
  -d postgres:16

npm install
npx prisma generate          # the typed client: before a build, a type check or a test
npx prisma migrate deploy    # the tables, from prisma/migrations
npm run dev                  # http://localhost:3000/api
```

For a database of your own, set `DATABASE_URL` in `.env`. After a change to `prisma/schema.prisma`, run `npx prisma migrate dev --name <what-changed>`: it writes the next migration, applies it and makes the client.

## Try it

```bash
# 201
curl -i localhost:3000/api/users -H 'content-type: application/json' \
  -d '{"email":"alice@example.com","name":"Alice"}'
# The same again: 409, the address is taken

# 200
curl -i localhost:3000/api/users

# 400, each wrong field named
curl -i localhost:3000/api/users -H 'content-type: application/json' -d '{"email":"nope"}'

# 404
curl -i localhost:3000/api/users/00000000-0000-4000-8000-000000000000
```

With the `id` of a user, `GET /api/users/:id` answers 200.

## How it works

- `serve()` runs `bootstrap()` of `PrismaProvider` before it opens the port. If the database is down, the application logs why and exits with 1. On SIGTERM and SIGINT, `serve()` finishes the open requests, then runs `shutdown()`, which disconnects.
- Prisma gives `null` for an unknown id, and a handler that returns `null` answers 200. The controller throws an `AppError`, which makes it a 404.
- The unique constraint decides whether an address is taken, not a query before the insert. Prisma reports it as `P2002`, and the repository answers 409.
- `DATABASE_URL` holds the password, so it has no default. The application does not start without it (EXP4008).
- `GET /users` returns the 100 newest users: a real application adds paging.
- The routes are open to everyone. [03-authorization-rbac](../03-authorization-rbac/) shows a sign-in.

## Files

| File                               | What it shows                                    |
| ---------------------------------- | ------------------------------------------------ |
| `prisma/schema.prisma`             | The table; `prisma/migrations` has its SQL       |
| `src/providers/prisma.provider.ts` | The client, with `bootstrap()` and `shutdown()`  |
| `src/users/user.repository.ts`     | The queries, and the 409 from the constraint     |
| `src/users/user.controller.ts`     | The routes, and the 404                          |
| `src/env.ts`                       | The settings, checked when the application loads |
| `test/app.spec.ts`                 | Tests with the provider replaced: no database    |
| `test/users.spec.ts`               | Tests against PostgreSQL                         |

## Tests

```bash
SKIP_DB=1 npm test                    # without a database
set -a; . ./.env; set +a; npm test    # with the one above
```

Both need `npx prisma generate` first. `npm run check` checks the wiring without a server or a database, with the values in `.env`.

## Next

- [The life cycle](https://doc.expresso-ts.com/docs/v5-preview/application#the-life-cycle)
- [Environment variables](https://doc.expresso-ts.com/docs/v5-preview/environment)
- [Testing](https://doc.expresso-ts.com/docs/v5-preview/testing)
