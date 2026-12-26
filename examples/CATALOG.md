# ExpressoTS v4 Example Catalog

Runnable examples for [ExpressoTS v4](https://doc.expresso-ts.com/).

Each project maps to one guide or feature doc. Clone the repo, open the folder, follow its README.

| Example                                           | Feature                             | Documentation                                                                                                                        |
| ------------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| [01-starter-api](./01-starter-api/)               | Minimal REST API, middleware preset | [First steps](https://doc.expresso-ts.com/docs/core/first-steps)                                                                     |
| [02-jwt-authentication](./02-jwt-authentication/) | JWT, AuthProvider, guards           | [Authentication](https://doc.expresso-ts.com/docs/guides/authentication)                                                             |
| [03-authorization-rbac](./03-authorization-rbac/) | Roles, permissions, ownership       | [Guards](https://doc.expresso-ts.com/docs/features/guards), [Authorization](https://doc.expresso-ts.com/docs/features/authorization) |
| [04-database-inmemory](./04-database-inmemory/)   | InMemoryDBProvider                  | [Database integration](https://doc.expresso-ts.com/docs/guides/database-integration)                                                 |
| [05-database-postgres](./05-database-postgres/)   | PostgreSQL lifecycle provider       | [Database integration](https://doc.expresso-ts.com/docs/guides/database-integration)                                                 |
| [06-database-prisma](./06-database-prisma/)       | Prisma ORM                          | [Database integration](https://doc.expresso-ts.com/docs/guides/database-integration)                                                 |
| [07-file-upload](./07-file-upload/)               | `@FileUpload`, multer               | [File upload](https://doc.expresso-ts.com/docs/guides/file-upload)                                                                   |
| [08-events](./08-events/)                         | Type-safe events                    | [Events](https://doc.expresso-ts.com/docs/features/events)                                                                           |
| [09-message-queue](./09-message-queue/)           | BullMQ + Redis provider             | [Lifecycle](https://doc.expresso-ts.com/docs/core/lifecycle)                                                                         |
| [10-redis-cache](./10-redis-cache/)               | Redis cache provider                | [Provider ecosystem](https://doc.expresso-ts.com/docs/guides/provider-ecosystem)                                                     |
| [11-testing](./11-testing/)                       | Unit, integration, load tests       | [Testing](https://doc.expresso-ts.com/docs/features/testing)                                                                         |
| [12-docker-compose](./12-docker-compose/)         | Multi-service Docker dev            | [Deployment](https://doc.expresso-ts.com/docs/guides/deployment)                                                                     |
| [13-micro-api](./13-micro-api/)                   | Micro API template                  | [Micro API](https://doc.expresso-ts.com/docs/guides/micro-api)                                                                       |
| [14-interceptors](./14-interceptors/)             | AOP interceptors                    | [Interceptors](https://doc.expresso-ts.com/docs/features/interceptors)                                                               |
| [15-openapi-studio](./15-openapi-studio/)         | OpenAPI + Studio                    | [OpenAPI](https://doc.expresso-ts.com/docs/features/openapi), [Studio](https://doc.expresso-ts.com/docs/studio/overview)             |
| [16-oauth-sign-in](./16-oauth-sign-in/)           | Google, GitHub sign-in (v5 preview) | [@expressots/auth](../packages/auth/README.md), not on npm yet                                                                       |

## Requirements

- Node.js `>= 22`; 16-oauth-sign-in needs `>= 22.9.0`
- npm (or pnpm/yarn)
- Optional: Docker for Postgres, Redis, and compose-based examples

## Quick start

Until 5.0.0 is on npm, clone the branch `4.x`: the examples on `main` name packages of 5.0.0, such as `@expressots/compat`, and do not install yet. After that, leave out `--branch 4.x`.

```bash
git clone --branch 4.x https://github.com/expressots/expressots.git
cd expressots/examples/01-starter-api
npm install
cp .env.example .env
npm run dev
```

## Versions

The `package.json` of each example pins the `@expressots/*` release it runs on, and every release updates it.
