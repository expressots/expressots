# 05-database-postgres

PostgreSQL with [`pg`](https://node-postgres.com): one pool for the application, opened at the start and closed at the stop, and a repository that writes its own SQL.

## Run

Node.js 22.9.0 or newer.

Create `.env` with a random password, and start PostgreSQL with the same one:

```bash
cp .env.example .env
sed -i.bak "s|^DB_PASSWORD=.*|DB_PASSWORD=$(openssl rand -hex 24)|" .env && rm .env.bak

docker run --name expressots-05-postgres \
  -e POSTGRES_PASSWORD="$(grep '^DB_PASSWORD=' .env | cut -d= -f2-)" \
  -e POSTGRES_DB=expressots \
  -p 127.0.0.1:5433:5432 \
  -d postgres:16

npm install
npm run dev    # http://localhost:3000/api
```

For a database of your own, set the other `DB_` variables of `.env` too.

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

- `serve()` runs `bootstrap()` of `PostgresProvider` before it opens the port. If the database is down, the application logs why and exits with 1. On SIGTERM and SIGINT, `serve()` finishes the open requests, then runs `shutdown()`, which closes the pool.
- Every value goes to PostgreSQL as a parameter (`$1`), never as part of the SQL.
- The unique constraint decides whether an address is taken, not a query before the insert: of two requests sent together, one gets 201 and the other 409.
- `DB_PASSWORD` has no default. The application does not start without it (EXP4008).
- `GET /users` returns the 100 newest users: a real application adds paging.
- The routes are open to everyone. [03-authorization-rbac](../03-authorization-rbac/) shows a sign-in.

## Files

| File                                 | What it shows                                    |
| ------------------------------------ | ------------------------------------------------ |
| `src/providers/postgres.provider.ts` | The pool, with `bootstrap()` and `shutdown()`    |
| `src/users/user.repository.ts`       | The SQL, and the 409 from the unique constraint  |
| `src/users/user.controller.ts`       | The routes, and the 404                          |
| `src/env.ts`                         | The settings, checked when the application loads |
| `test/app.spec.ts`                   | Tests with the provider replaced: no database    |
| `test/users.spec.ts`                 | Tests against PostgreSQL                         |

## Tests

```bash
SKIP_DB=1 npm test                    # without a database
set -a; . ./.env; set +a; npm test    # with the one above
```

`npm run check` checks the wiring without a server or a database, with the values in `.env`.

## Next

- [The life cycle](https://doc.expresso-ts.com/docs/v5-preview/application#the-life-cycle)
- [Environment variables](https://doc.expresso-ts.com/docs/v5-preview/environment)
- [Testing](https://doc.expresso-ts.com/docs/v5-preview/testing)
- [06-database-prisma](../06-database-prisma/): the same with an ORM
