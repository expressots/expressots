# 04-database-inmemory

A CRUD API with a repository that keeps its users in a `Map`: the smallest storage, for a demo, a test or the first day of a project.

## Run

Node.js 22.9.0 or newer.

```bash
npm install
npm run dev    # http://localhost:3000/api, or PORT=4000 npm run dev
```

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

With the `id` of a user, there are also `PUT /api/users/:id` (200) and `DELETE /api/users/:id` (204).

## How it works

- `@provideSingleton()` makes one `UserRepository` for the application, so its `Map` lasts between requests. A restart forgets the users, and two processes do not share them.
- The controller takes it with `inject(UserRepository)`. No module lists it.
- The schemas check the id and the body before the handler runs. A property the schema does not list is removed.
- An unknown id is a 404 because the handler throws an `AppError`. A handler that returns `null` answers 200.
- The routes are open to everyone. [03-authorization-rbac](../03-authorization-rbac/) shows a sign-in.

## Files

| File                           | What it shows                                       |
| ------------------------------ | --------------------------------------------------- |
| `src/users/user.repository.ts` | The `Map`, and the 409 for an address that is taken |
| `src/users/user.controller.ts` | The five routes, and the 404                        |
| `src/users/user.dto.ts`        | The schemas, and the types they give                |
| `src/app.ts`                   | `createApp()` with the prefix and security headers  |

## Tests

```bash
npm test    # the wiring check, then the tests: no server, no port
```

## Next

- [Providers and tokens](https://doc.expresso-ts.com/docs/v5-preview/application#providers-and-tokens)
- [Routes and schemas](https://doc.expresso-ts.com/docs/v5-preview/routes)
- [05-database-postgres](../05-database-postgres/): the same users in PostgreSQL
