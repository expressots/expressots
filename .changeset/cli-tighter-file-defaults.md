---
"@expressots/cli": minor
---

The files that `containerize`, `cicd` and `new` write have tighter defaults. Files that exist stay as they are until you write them again with `--force`.

- **Env files:** `.dockerignore` keeps `.env` and `.env.*` out of the images in every folder, and lets `.env.example` in. An env file that `bootstrap()` gives another name is kept out by its path. The development image has only those that `bootstrap()` reads in development: `Dockerfile.development.dockerignore`, which 4.6.4 writes for some applications, is now there whenever development reads one, and `containerize --force` removes it when development reads none any more.
- **Secrets and keys:** `.dockerignore` lists `.dev.vars`, `*.pem` and `*.key` in every folder too. A certificate that the application reads needs a line such as `!certs/ca.pem`.
- **Development image:** it runs as `node`, or `bun` with Bun. On Linux, unless `id -u` prints 1000, run `export USER_ID=$(id -u)` before `docker compose up --build`, so that it can write to the mounted `src`.
- **Pipelines:** GitHub workflows have `permissions: contents: read`, and a job names what it needs beyond that. `@railway/cli` and `codecov` are at an exact version. `cicd` refuses a `--branch`, `--docker-registry` or `--node-version` that cannot be one, and says what to give.
- **v5 starter:** `.gitignore` lists `.env.*` too, and leaves `.env.example` in.
