---
"@expressots/cli": minor
---

The files that `containerize`, `cicd` and `new` write have tighter defaults. Files that exist stay as they are until you write them again with `--force`.

- **Env files:** `.dockerignore` keeps every env file out of the images. The development image has only those that `bootstrap()` reads in development: `Dockerfile.development.dockerignore`, which 4.6.4 writes for some applications, is now there whenever development reads one.
- **Development image:** it runs as `node`, or `bun` with Bun. On Linux, unless `id -u` prints 1000, run `export USER_ID=$(id -u)` before `docker compose up --build`, so that it can write to the mounted `src`.
- **Pipelines:** GitHub workflows have `permissions: contents: read`, and a job names what it needs beyond that. `@railway/cli` and `codecov` are at an exact version. `cicd` refuses a `--branch`, `--docker-registry` or `--node-version` that cannot be one, and says what to give.
- **v5 starter:** `.gitignore` lists `.env.*` too, and leaves `.env.example` in.
