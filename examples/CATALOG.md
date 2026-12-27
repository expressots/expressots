# ExpressoTS Example Catalog

Runnable examples for [ExpressoTS](https://doc.expresso-ts.com/).

Each project maps to one guide or feature doc. Clone the repo, open the folder, follow its README.

The examples move to ExpressoTS v5 one after another. The column **Version** says which one an example is written for: a v4 example runs on v5 packages through `@expressots/compat`. The v4 version of every example stays on the branch `4.x`.

| Version | Example                                           | Feature                             | Documentation                                                                                                                        |
| ------- | ------------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| v5      | [01-starter-api](./01-starter-api/)               | Minimal REST API                    | [Overview](https://doc.expresso-ts.com/docs/v5-preview/overview), [Routes](https://doc.expresso-ts.com/docs/v5-preview/routes)       |
| v5      | [02-jwt-authentication](./02-jwt-authentication/) | Sign-in with a JWT, `Authenticator` | [Guards](https://doc.expresso-ts.com/docs/v5-preview/guards), [Environment](https://doc.expresso-ts.com/docs/v5-preview/environment) |
| v5      | [03-authorization-rbac](./03-authorization-rbac/) | Roles, permissions, ownership       | [Guards](https://doc.expresso-ts.com/docs/v5-preview/guards)                                                                         |
| v4      | [04-database-inmemory](./04-database-inmemory/)   | InMemoryDBProvider                  | [Database integration](https://doc.expresso-ts.com/docs/guides/database-integration)                                                 |
| v4      | [05-database-postgres](./05-database-postgres/)   | PostgreSQL lifecycle provider       | [Database integration](https://doc.expresso-ts.com/docs/guides/database-integration)                                                 |
| v4      | [06-database-prisma](./06-database-prisma/)       | Prisma ORM                          | [Database integration](https://doc.expresso-ts.com/docs/guides/database-integration)                                                 |
| v4      | [07-file-upload](./07-file-upload/)               | `@FileUpload`, multer               | [File upload](https://doc.expresso-ts.com/docs/guides/file-upload)                                                                   |
| v4      | [08-events](./08-events/)                         | Type-safe events                    | [Events](https://doc.expresso-ts.com/docs/features/events)                                                                           |
| v4      | [09-message-queue](./09-message-queue/)           | BullMQ + Redis provider             | [Lifecycle](https://doc.expresso-ts.com/docs/core/lifecycle)                                                                         |
| v4      | [10-redis-cache](./10-redis-cache/)               | Redis cache provider                | [Provider ecosystem](https://doc.expresso-ts.com/docs/guides/provider-ecosystem)                                                     |
| v4      | [11-testing](./11-testing/)                       | Unit, integration, load tests       | [Testing](https://doc.expresso-ts.com/docs/features/testing)                                                                         |
| v4      | [12-docker-compose](./12-docker-compose/)         | Multi-service Docker dev            | [Deployment](https://doc.expresso-ts.com/docs/guides/deployment)                                                                     |
| v4      | [13-micro-api](./13-micro-api/)                   | Micro API template                  | [Micro API](https://doc.expresso-ts.com/docs/guides/micro-api)                                                                       |
| v4      | [14-interceptors](./14-interceptors/)             | AOP interceptors                    | [Interceptors](https://doc.expresso-ts.com/docs/features/interceptors)                                                               |
| v4      | [15-openapi-studio](./15-openapi-studio/)         | OpenAPI + Studio                    | [OpenAPI](https://doc.expresso-ts.com/docs/features/openapi), [Studio](https://doc.expresso-ts.com/docs/studio/overview)             |
| v5      | [16-oauth-sign-in](./16-oauth-sign-in/)           | Google, GitHub sign-in              | [@expressots/auth](../packages/auth/README.md), not on npm yet                                                                       |

## Requirements

- Node.js `>= 22`; the v5 examples need `>= 22.9.0`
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
