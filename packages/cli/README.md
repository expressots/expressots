<div align="center">
  <a href="https://expresso-ts.com">
    <img src="https://raw.githubusercontent.com/expressots/expressots/main/packages/core/media/expressots.png" alt="ExpressoTS" width="120">
  </a>

  <h1>@expressots/cli</h1>

  <p>Command-line tool for scaffolding, generating, and deploying ExpressoTS applications.</p>

  <p>
    <a href="https://www.npmjs.com/package/@expressots/cli"><img src="https://img.shields.io/npm/v/@expressots%2Fcli?style=flat-square&color=181717&logo=npm&logoColor=white" alt="npm"></a>
    <a href="https://github.com/expressots/expressots-cli/blob/main/LICENSE.md"><img src="https://img.shields.io/github/license/expressots/expressots-cli?style=flat-square&color=181717" alt="License"></a>
    <a href="https://discord.com/invite/PyPJfGK"><img src="https://img.shields.io/badge/Discord-join-5865F2?style=flat-square&logo=discord&logoColor=white" alt="Discord"></a>
    <a href="https://github.com/expressots/expressots/actions"><img src="https://img.shields.io/github/actions/workflow/status/expressots/expressots/ci.yml?branch=main&style=flat-square&logo=github&label=build" alt="Build"></a>
  </p>

  <p>
    <a href="https://doc.expresso-ts.com">Documentation</a> ·
    <a href="https://doc.expresso-ts.com/docs/cli/overview">CLI Reference</a> ·
    <a href="https://github.com/orgs/expressots/projects/5">Project Board</a> ·
    <a href="https://discord.com/invite/PyPJfGK">Community</a>
  </p>
</div>

---

## Install

```bash
npm i -g @expressots/cli
```

Or scaffold a project without a global install:

```bash
npx @expressots/cli new my-app
```

Note: scaffolding fetches templates from [expressots/templates](https://github.com/expressots/templates) at the git tag matching the CLI version (for example, CLI `4.0.0` clones the `v4.0.0` templates tag), so the CLI and its templates always move together. Without that tag, `new` and `create` fail and name it; they copy from no other version.

## What This Package Does

The ExpressoTS CLI creates new projects, generates controllers, use-cases, providers, and modules, manages CI/CD pipelines, Docker and Kubernetes configs, and handles deployment workflows, all from the terminal.

## Quick Look

```bash
expressots new my-app -p npm
cd my-app
expressots generate service order/create post
expressots dev
```

### v5 and v4

`expressots new` writes a v5 project. `--compat` writes a v4 one, on
`@expressots/compat`; the options `-t`, `-s`, `-e` and `--target` belong to it:

```bash
expressots new my-app -p npm --compat                              # application template
expressots new edge -p pnpm --compat -t micro --target cloudflare  # Cloudflare Workers
```

`generate`, `check`, `inspect`, `openapi`, `llms` and `dev` tell the two apart by `package.json`:
with `@expressots/adapter-express` a project is v4, without it v5. `preview: "v5"` in
`expressots.config.ts` makes a project with both v5. `generate` writes nothing where
neither the adapter nor `@expressots/core` is a dependency.

### Runtime

`expressots dev` and `expressots prod` launch the app with Bun when the project
was created with Bun (a `bun.lock` is present) and the `bun` binary is
installed; otherwise they use Node (`tsx` in dev). Override per invocation with
`--runtime node|bun`, or for scripts and CI with `EXPRESSOTS_RUNTIME=node|bun`.
`expressots build` always compiles with `tsc`.

`expressots prod` starts the app with `NODE_ENV=production`, so the Studio agent
and other development features stay off. Another explicit value, such as
`NODE_ENV=staging`, is kept; `development` is not. It gives Node no `.env`: the platform
sets the variables. To try a v5 build with the file, use the starter's `npm run prod`.

### Checking a project

`expressots check` builds the application without starting it, so a module, route
or dependency that does not resolve fails. No provider's `bootstrap()` runs, and
nothing listens: a wrong secret or an unreachable database passes. Start the
application to find those.

`--json` prints one JSON object and nothing else. The framework's development
warnings that have a code, such as `EXP3001` for `@validatedBody()` without a
schema, are in it as `warnings: [{ code, summary, why, fix }]`; without `--json`
they are printed. A warning passes: the exit code stays 0. `NODE_ENV=production`
and `EXPRESSOTS_DEV_WARNINGS=off` turn them off. `EXP4011`, `EXP4012`,
`EXP4014` and `EXP4017`, about what a v4 application runs without or shares, are
always listed. In a v4 project this needs `@expressots/core` 4.6 or later.

Version 5 has no custom scopes: an application with one does not start, and no
container gives an instance of one (`EXP4013`).
`check` names each class whose scope the source shows, with its file and the fix,
without a start: `@provideSingleton()`, with the tenant's or user's id passed in
each call. It finds `@provideInScope()`, `@Provider({ scope })`, a scope given by a
module or by `ProviderManager`, and `bind(…).inScope()`.

A v4 project on 5 sets three packages: `"@expressots/core":
"npm:@expressots/compat@^5.0.0"`, and `@expressots/adapter-express` and
`@expressots/shared` to `^5.0.0`. An adapter left below 5 brings a second copy of
v4's core, and no package manager warns: `check` fails with `EXP4018`. Core left
without `npm:@expressots/compat` is v5: `check` fails with `EXP1012`. A plain
`npm install` keeps an installed core 5: use
`npm install @expressots/core@npm:@expressots/compat@5`.

### Checking a v5 project

`expressots check`, `inspect` and `openapi` load `src/app.ts` (or `--app <file>`)
without starting it. As the template's `dev` script does, they read the project's
`.env`, the one beside `expressots.config.ts`; a variable already set in the
shell wins. A variable that `defineEnv()` finds missing, or not as its schema asks,
fails the check; a well-formed wrong value passes.

`check` also reads the source files for controllers (`@controller()` and
`defineController()`) that no module of the application lists, also in a file
nobody imports: their routes answer 404. It names each with its file and the fix,
with the code `EXP4002`, and under `warnings` with `--json`. The check still passes, since the project may hold
another application. Test files and controllers still on v4 are left out. Routes
that change data and have no guard, in an application with `authenticate`, are
under `warnings` too, without a code.

`check` also names the wiring mistakes that `createApp()` lets pass, each with its
class or token, the file, the reason and the fix. It fails for:

- a listed class with routes, its own or inherited, and no `@controller()`, and a
  provider without `useClass`, `useValue` or `useFactory`, or with one misspelt
  (`EXP1016`);
- an abstract class that is created itself, without what it leaves to its
  subclasses (`EXP1016`);
- a provider entry without `provide`, or with it misspelt, and a function in
  `guards` or `interceptors` (`EXP4006`);
- a constructor that asks for something: v5 gives it `undefined`, and
  dependencies come from `inject()` (`EXP1002`);
- a route's `status` that is not from 200 to 599 (`EXP4006`);
- a `params` schema that asks for what the path does not have, a `body` schema on
  a `GET`, and `/{id}` in place of `/:id` (`EXP4006`);
- a handler that is static, `#private`, a getter or named by a symbol (`EXP1016`);
- a route handler that changes its own controller, which is frozen (`EXP1010`);
- `@expressots/compat` installed in the place of `@expressots/core` or
  `@expressots/micro`, as an install can leave it after an upgrade (`EXP4022`).

It passes with a warning (`EXP1016`) for a controller without a route, a factory
that gives a promise, a key no provider has, and a method with nearly the name of
`bootstrap()` or `shutdown()`. It warns of an `@onEvent()` class no module lists
(`EXP4002`) and a parameter twice in one path (`EXP4006`). An error thrown in a constructor
or a factory is reported with the class or the token it belongs to.

### Checking a project on v4 and v5

After `expressots upgrade --write` has moved some modules, v4's application answers
behind v5's. `expressots check` then checks both halves in one run: v5's from
`src/app.ts`, and v4's from `src/main.ts`, which stops where it calls
`getRequestListener()`, before a port opens. A `main.ts` without that call is not
run, and `check` says that the v4 half is not covered. One that has the call and does
not get to it in the check run, since it stands under a condition, fails the v4 half:
call `getRequestListener()` in every run.

The exit code is 1 if either half fails, and the message says which one. With
`--json`, `ok` is both, the counts are v5's, `v4` has v4's own (`ok`, `controllers`,
`routes`, `providers`, `warnings`), and `error.half` is `"v4"`, `"v5"` or `"both"`, as
for a syntax error in a file both load. While `src/app.ts` does not load, v4's half
cannot be checked: `v4.error.name` is then `NotChecked`.

`expressots inspect` lists v4's routes after v5's; with `--json` they are in
`v4.routes`, as `{ method, path, controller, handler }`. v5 is asked first: where one of
its routes takes the requests of a v4 route, `answeredBy` names it. Without `controller`,
two controllers declare that route. If the v4 half does not start, v5's routes are
listed, `v4.error` says why, and the exit code is 1. An `@expressots/core` older than the
CLI does not list v4's routes, and `inspect` says so.

### Use cases

In a v5 project `expressots g s order-create post` writes the controller, its DTO and,
the first time, `OrderModule`. The logic goes into the controller, which calls the
repository. When a route does more than one thing, such as store and then publish an
event, `expressots g usecase order-create` writes `CreateUseCase` beside it: inject
it in the controller. In a v4 project `g s` still writes the use case too.

### Names of generated classes

A name starts with a letter and has only letters, digits, `-` and `_`. Folders go in
front, with `/`: `billing/invoice-create`. A name that no class can be made of, such as
`1users`, is refused before anything is written, with a command that works.

A class is named after the last word: `expressots g s order-create` writes
`CreateController`. A name that the project has already, or that the file imports,
gets the feature in front: `g s invoice-create` then writes
`InvoiceCreateController`, and says so. Existing classes and file names stay as
they are.

With no folder left to put in front, nothing is written, and the message has a
command that works: when `src/health.controller.ts` has `HealthController`,
`g c health` is refused and names `g controller app/health`. Events and configs keep
the name you gave, or are refused.

`g handler send-mail --event order-placed` writes no priority: a handler has 0 without
one, and 100 on the v4 API. `--priority 5` writes it. Lower runs first.

Where a file exists already, `g` asks before it overwrites it. In CI, pipe the answer:
`yes | expressots g dto user`. If the input ends without an answer, `g` writes nothing,
names the file and exits with 1.

A v4 route is the feature's: `g s user/create post` is `POST /user` and
`g s user/list get` is `GET /user`. (With `opinionated: false` it is the resource's own
name, `/create`.) It is taken when another controller answers the same method on the
same path. The new one then gets the folders and its own name, and says so:
`g s user/find get` is `GET /user/find`. A controller whose routes cannot be read, or
that has none yet, takes its whole prefix.

With `opinionated: false`, `g s` and `g c` write the route of the method you give,
`@Post("/")` with an `execute()` that returns `"Ok"`; the use case and the DTO stay
apart. Without a method the controller is an empty class.

A v5 route always has both, `/order/create`. One that the project answers already, with
the same method, is refused, since the application would not start (`EXP1009`). A new
route is listed before the one that would take its requests, `/users/me` before
`/users/:id`; if their modules come in the other order, `g` writes nothing and names
what to change in `createApp()`.

### Guidance for AI coding tools

`expressots llms` prints the `llms.txt` of the installed `@expressots/core`
(`--package` for another), to paste or to append to a rules file. In a v5
project it prints the v5 API alone, and names the file that has v4's.

### Container files

`expressots containerize docker`, `compose` or `kubernetes` creates the files that
are missing and leaves those that exist as they are, whatever is in them: Docker,
Compose, Kubernetes and the pipelines of `--include-ci`. It lists both, and exits
with 0 also when there was nothing to write. `--force` writes all of them again, and
your changes in them are lost. `expressots cicd` and `expressots migrate`, with
`init` or `generate`, treat their files in the same way.

`--preset` changes the image of production and staging:

| Preset         | What the image has                                                                                                     |
| -------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `standard`     | Two stages, no npm, a user without rights, a health check                                                              |
| `minimal`      | Node alone in one layer, and dependencies without type declarations and source maps                                    |
| `secure`       | No npm, and files the app cannot change; Compose and Kubernetes let it write to `/tmp` alone and take its capabilities |
| `fast-startup` | The dependencies compiled already, which needs Node 22 or newer                                                        |
| `multi-arch`   | ARM64 and x86_64, with the `docker buildx` command it prints; the GitHub pipeline builds both                          |

- The images and the pipelines use Node 24, or the version that `engines.node` in
  `package.json` keeps to, such as 20 for `20.x`. `cicd --node-version` sets another one:
  numbers alone, such as `22` or `22.11.0`. `cicd` stops before it writes when that value,
  `--branch` or `--docker-registry` cannot be one, and says what to give.
- An image for production starts with `node`: npm, Yarn and Corepack are not in it, so
  `docker run <image> npm run …` finds no npm.
- With `--env development` it writes the development files alone. The production
  `Dockerfile` comes with them for `kubernetes` and `--include-ci`, which use it.
- With `--env staging` it writes `Dockerfile.staging`, which its Compose file and the
  pipelines build.
- `--include-security-scans=false`, or `--ci-strategy basic`, leaves the scans out of
  the pipelines.
- When a file is kept and one that belongs to it is new, such as a compose file and
  its Dockerfile, it says that they may not fit. It merges nothing.
- The image of production has the folder that `outDir` names in `tsconfig.build.json`, or
  in `tsconfig.json`. Folders and env files may have spaces and letters of any language
  in their names. For a name that a Dockerfile cannot have, such as one with a quote, a
  line break or a `$`, the command stops before it writes, and says which file has it
  and what to change. An env file with such a name is left out, with a warning.
- No image has an env file: `.dockerignore` keeps them all out, in every folder, with
  `.dev.vars`, `*.pem` and `*.key`. A certificate that the application reads needs a line of
  its own there: `!certs/ca.pem`. The application gets its variables from where it runs. In
  development, `docker-compose.development.yml` gives it the files that `bootstrap()` reads:
  `.env`, `.env.local`, and its own file with that file's `.local`. A
  `Dockerfile.development.dockerignore` of an earlier version goes with `--force`.
- Without a lock file, the image installs what `package.json` allows, such as with
  `npm install` in place of `npm ci`. `packageManager` in `package.json` then says which
  package manager. Once there is a lock file, run the command again with `--force`.
- With npm and Yarn 1, the production image leaves out Studio and its agent when they are in
  `devDependencies`.
- The Compose file of production and staging gives the application 15 seconds to stop
  (`stop_grace_period`), more than its own shutdown takes.
- The development image runs as `node`, or as `bun` with Bun, and that user owns the
  dependencies and `dist`. On Linux it needs your user id to write to the mounted `src`:
  unless `id -u` prints 1000, run `export USER_ID=$(id -u)` before `docker compose up --build`.
  With rootless Docker, use `USER_ID=0`: there that is your own user.
- Each install has the settings of the registry: `.npmrc` (npm, pnpm, Yarn 1, Bun),
  `.yarnrc` (Yarn 1), `.yarnrc.yml` (Yarn 2 and later) or `bunfig.toml` (Bun). When they
  hold a token, the build gets it as a secret, so it is in no layer and no history. Keep
  the whole secret in the variable: a value with a variable in it counts as harmless, so a
  password written out beside the variable, or a default inside it, stays in the development
  image. The Dockerfile, the next steps, the compose files and the pipelines name what to pass:
    - A variable, such as `${NPM_TOKEN}`: `docker build --secret id=NPM_TOKEN,env=NPM_TOKEN .`
    - A variable that the file marks as optional is passed in the same way, and the build works
      without it: `${NAME?}` for npm 11, pnpm 11 and later, and Bun; `${NAME:-default}` and
      `${NAME-default}` for pnpm, and for Yarn 2 and later. An empty default needs pnpm 12. An
      empty variable counts as not set. The default is a part of the file and
      stays in the image, so do not put a token there.
    - A token in the file itself. In a comment not every token is recognised, so delete it there:
      `docker build --secret id=npmrc,src=.npmrc .` The build then leaves the file out, and a
      pipeline reads its text from the secret `NPMRC`. Yarn 2 and later needs its file for
      every command, so there only a variable works, and `containerize` says so.
    - In a pipeline, the steps that install or audit on its runner use the same secret. They
      write the text of `NPMRC` to the file for as long as the command runs, and keep a file
      that is in the checkout. GitHub, Jenkins and Azure DevOps give the secret to these
      steps alone. GitLab, CircleCI and Bitbucket give it to every job by themselves.
    - Without a token nothing changes: `docker build .`

    The ignore files leave out every other `.npmrc`, `.yarnrc`, `.yarnrc.yml`,
    `bunfig.toml` and `.pnpmrc`: those of another package manager, and those in subfolders, which no
    install from the root reads. If the app itself needs one, and it has no token, add
    `!path/to/it` at the end of the ignore file.

    Run `containerize --force` and `cicd --force` again when a project gets its first token,
    and after an update from a CLI before 5.0.0.

- The Deployment for Kubernetes runs the app as the user of the generated image, by its
  number 1001, without capabilities, and with the seccomp profile `RuntimeDefault`. For a Dockerfile that is not
  from the CLI there is a comment in place of the `securityContext`. `expressots migrate`
  from Docker Compose to Kubernetes does the same for the app.
- A project with local packages (`file:`) gets `docker:setup` in its `package.json`,
  and `docker:build` and `docker:run` when there is a `Dockerfile`. A script that
  exists with another command stays, unless `--force`.
- The health check asks for the project's own health route, such as
  `GET /api/health`: `containerize`, `migrate` and `profile optimize` read it, with
  the global prefix, from the source, and run none of it. When there is none, when it
  has guards, or when its prefix is worked out at run time, they ask no path and only
  see whether the port is open. The command says which of the two it wrote.
- The Compose file asks for each variable that the application needs, as
  `API_KEY: ${API_KEY:?set API_KEY}`: `docker compose up` stops and names the one that
  is missing. In development it is `${API_KEY:-}`, and the application says so itself.
  The command reads the names from the source, and runs none of it: the schema of
  `defineEnv()` in v5, and `envFileConfig.required` of `bootstrap()` in v4. A value of
  a `.env` file or a default is never written. What it cannot read, such as a schema
  that a function makes, it leaves out and names in its output.
- For Kubernetes, `k8s/configmap.yaml` and `k8s/deployment.yaml` name these variables in a
  comment, and so does the output. Secret ones belong in a Secret.
- With a database, the Compose file of production and staging asks for
  `POSTGRES_PASSWORD`, in the shell or in `.env`, and only the application reaches the
  database and Redis. The password is a part of `DATABASE_URL`, so use letters and
  digits only: `openssl rand -hex 24`. Development starts with nothing set, and has
  their ports on `127.0.0.1`, for tools on the same machine.
- PostgreSQL keeps the password that its volume was first started with. After you set
  another one, or write an older file again with `--force`, give it to the database:

    ```bash
    docker compose up -d db
    docker compose exec db psql -U postgres -c "ALTER USER postgres PASSWORD 'the new one'"
    ```

    When a Compose file is kept, the command names the lines that a new one has in
    another way.

- In the GitHub pipelines, `cicd`'s too, every action that is not GitHub's own
  `actions/*` is named by the commit of a released version. In those of the other
  platforms, Trivy and kubectl are images at a version and its digest; the official
  images, such as `node`, are at a major version. The Railway tool from npm
  and the Codecov CLI are at an exact version. The token of a GitHub workflow reads the repository, and a job
  that needs more, such as the one that pushes an image, names it. `cicd validate` checks
  the files that both commands write, in `--output-dir` when it is given.

### What a pipeline runs

`expressots cicd` and `containerize --include-ci` read `package.json` when they write a
pipeline. After a change of its scripts, run the command again with `--force`.

| Step                            | Written when the project has                                                                                                               | Runs                                     |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------- |
| Lint                            | a `lint` script                                                                                                                            | that script                              |
| Format (`containerize`, GitHub) | a script such as `format:check`, or Prettier                                                                                               | that script, or `prettier --check`       |
| Coverage                        | a `coverage`, `test:coverage` or `test:cov` script, or a `test` script that ends in Jest, or in Vitest with a `@vitest/coverage-*` package | that script, or `test` with `--coverage` |

- The command says which of the lint job and the coverage step it left out, and how to
  get it. Tests that the coverage runs too are run once.
- A lockfile has to be committed: the pipeline installs from it. The command says so
  when there is none, or when `.gitignore` lists it.
- A project with pnpm gets the version that `packageManager` in `package.json` names, or
  one that reads its lockfile.
- A project with Yarn 2 or later names it in `packageManager`, for Corepack, or has it in
  the repository, as `yarnPath` in `.yarnrc.yml`. The image needs
  `nodeLinker: node-modules` in that file.
- CircleCI deploys to Kubernetes with `KUBE_CONFIG`, an environment variable of the
  project: the kubeconfig in base64.
- On every platform, a critical weakness in the image that the run pushed stops the
  pipeline before a deployment, when a newer version fixes it. The others are listed.
- The deployment takes the image that the run pushed. Railway, Fly.io, Render and Amazon
  ECS build or choose their own: a comment in the file says so.
- The audits and scans of the dependencies stop nothing, and neither does an upload of
  a report that fails. A comment in the file says so.

### Tests in CI

When the project's `test` script runs `expressots check`, as in a new v5 project, the
tests need the variables that the application requires. The pipelines of `cicd` and of
`containerize --include-ci` then take them from the secrets of the platform, for the
step that runs the tests alone.

- Both commands list the variables. No value is written to a file or printed.
- Make values for tests, not those of production: a test job runs the code of every
  branch.
- The job stops before the tests and names a variable that has no value; Jenkins names
  the credential that it does not find.
- Pull requests from forks get no secrets on GitHub, GitLab, CircleCI and Azure, nor do
  those of Dependabot on GitHub. Their test job fails, and its message says so. For
  Dependabot, add the same names to the Dependabot secrets of the repository.

### End-to-end tests in CI

`expressots cicd generate <platform> --include-e2e` adds a job that starts the
application and runs the `test:e2e` script of `package.json`. A project without that
script gets no such job, and the command says so.

- The application starts with the `start` script or, without one, with `node` and the
  compiled entry point. The job asks its health route until it answers, for a minute
  at most, and shows what the application wrote at the end.
- Each variable that the application requires comes from the secrets of the platform:
  the command lists them. The job stops and names the one that has no value.
- GitLab's job has a PostgreSQL of its own, in `DATABASE_URL`, when the project uses
  PostgreSQL. On the other platforms, add a database to the job yourself.
- With `containerize --include-ci --include-e2e`, the GitHub pipeline tests the image
  that it pushed. The pipelines of the other platforms have no such job. It does not
  run for a pull request: one from a fork gets no secrets, and none pushes an image.

### Development in Docker

`expressots dev -c` starts the project's containers; `-b` rebuilds them first and
`-d` leaves them in the background. In the foreground it exits with the code of
Docker Compose, as `container-dev attach`, `shell`, `logs` and `start -c` do.
Ctrl+C is no failure: the command waits for Compose to stop and exits with 0.
Both exit with 1 when Docker is not running. When `Dockerfile.development` or
`docker-compose.development.yml` is missing, `dev -c` creates what development
lacks, replaces no file, and lists what it created and kept; `container-dev`
exits with 1 and names the command that creates them.

In a project with local packages (`file:` or `link:`), `dev -c` and
`container-dev start -c` run its `docker-setup.js` before every build: with `-b`, the
first time, and when an image is missing. The script makes `package.docker.json` and
`.docker-deps`, from tarballs and from folders, also those that `overrides` names. They run no script that is a link out
of the project's folder.

Of a folder it packs the `files` of its `package.json`. Without them, it packs
everything but `node_modules`, `.env` files and, in a git repository, what git ignores.
Built files that git ignores stay when `main`, `exports`, `bin` or `types` name one of
them. The script lists what it left out; a package that needs it names it in `files`.

`expressots dev` runs the project with the `tsx` in its `node_modules`, or the one on
PATH, and names the command that installs it when there is neither.

In a v5 project `expressots dev` reads `.env`, as the starter's `npm run dev` does. A
variable already set in the shell wins, and a missing file is no error. A change of `.env`
does not restart the application: press Enter, or with Bun start the command again. A v4
project, also one with a part on v5, loads its files itself, with `loadEnvSync()` or
`bootstrap()`.

`expressots dev` sets `NODE_ENV=development` in a v5 project unless the shell or `.env`
has a value: v5 takes an unset one for production.

### Checking a Dockerfile or an image

`expressots profile container` scores a Dockerfile (`-f`), `report` gives the same as
`--format json|html` too, to `--output <file>`, `optimize` suggests changes, and
`image <name>` reads a built image. `--include-security=false` and
`--include-size=false` leave those findings out, and out of the score; for an image,
the `trivy` scan and the size. `--severity` is the least severe finding that
`container` and `report` show.

`image` looks for high and critical vulnerabilities with
[trivy](https://trivy.dev/docs/latest/getting-started/installation/). Without it, it
says that the image was not scanned. `--format json` has the same in `scan`:
`scanned: false` with a `reason`, or `scanned: true` with the `vulnerabilities`. The
score of `container` and `report` is of the Dockerfile alone, and they say so.

### OpenAPI

`expressots openapi` writes an OpenAPI 3.1 document to `openapi.json` (`--out`,
`--title`). `--fail-on-drift openapi.json` exits 1, and writes nothing, when the
committed document no longer matches the project: run it in CI. When it matches, a
v4 project's document is written again, to `--out`; a v5 project's is not. In a
folder with no application, or with an `expressots.config.ts` that does not load, it
writes nothing and exits with 1, with every option.

In a v5 project the document comes from the application itself
(`src/app.ts`, or the file `--app` names), without starting it and without
`@expressots/studio`:

- Request schemas are the routes' own, through Standard JSON Schema: zod 4.6 and
  arktype have it, valibot with `toStandardJsonSchema()`. `"x-incomplete"` marks
  what JSON Schema cannot say, such as a `refine()`, and the command lists it. The
  checks valibot runs after a `transform()` are not marked.
- A body with a file (`z.file()`), or a list of them, among its fields is
  `multipart/form-data`; any other is `application/json`.
- Every route that reads a body lists 400, which malformed JSON gets without a schema
  too, and 413: a POST, PUT, PATCH or DELETE, and a GET with a `body` schema. The
  limit is 1 MiB where you set none. With `createApp(..., { maxBodySize: 0 })` only
  the routes that set their own list 413.
- `"x-guarded": true` marks a route with guards, `security: []` one without. The
  document shows guards only: a public route whose middleware refuses callers appears
  as open. `x-guarded` says that a guard exists, not what it decides.
  Role names are never written. A guarded route's `security` names the scheme its 401
  does: your authenticator's `scheme`, or `Bearer`. One that is
  [not registered](https://www.iana.org/assignments/http-authschemes), as `Cookie`, is
  not written: add yours to the document, or to a copy. The drift check ignores a
  scheme you added, unless it is to the letter what the command writes for a
  registered one (`bearerAuth`): name yours otherwise. Writing the document again
  replaces the file.
- Response bodies are not declared in v5, so they are not described.
- A path or a request schema that holds a secret from the environment stops the
  command. It looks at the shell's variables and at the `.env` files beside
  `expressots.config.ts`. **The variable's name decides**, not its value: a part of it
  has to say so, as in `BOT_TOKEN`, `STRIPE_SK`, `PASSWORD_SALT` or `apiKey`. The parts
  are `SECRET`, `TOKEN`, `PASS`, `PASSWORD`, `PWD`, `KEY`, `CREDENTIAL`, `PRIVATE`,
  `DSN`, `SALT`, `SEED`, `SIGNING`, `SIGNATURE`, `BEARER`, `SK` and `AUTH`, the last not
  in settings such as `AUTH_URL`. A URL with a password counts under any name. Not
  found: a secret under another name, one of fewer than eight characters, a common word
  such as `disabled`, and a value that your code changed first.
- While some modules are still on v4, the document has the v5 routes only. The
  command says so on stderr, also when `--fail-on-drift` passes or fails; its exit
  status and the document stay the same.
- `--src`, `--global-prefix` and `--api-version` are for v4 projects, and refused.

### Moving from Heroku

`expressots migrate generate --from heroku --to fly` (or `railway`) writes a
`migrate.js` that creates the application, sets its variables and deploys. Values
arrive as they are and are never printed. When a variable could not be
set, nothing is deployed: the script names it, says how to finish by hand, and
exits with 1. It also stops, before it creates anything, when it can read the
variables neither from Heroku nor from `.env.heroku`, or when a line of that file is
no variable, comment or empty line: it names the number of each such line and what is
wrong, never what is in it. An application that Heroku says has none is deployed.

Every command names the application: on Fly.io the one in `FLY_APP_NAME`, whatever
`fly.toml` says; on Railway the service named as in `HEROKU_APP_NAME`, and a second
run in the same folder goes on with it.

`railway.json` and `render.yaml` start the application with the first of these that
there is, and the command says which:

1. the `web` process of `Procfile`;
2. the `start` script of `package.json`;
3. `node` and the compiled entry point, such as `node dist/src/main.js`, as the
   `Dockerfile` does. `expressots build` resolves the path aliases, so it needs no flag.

From Docker Compose, both build the project's image, which starts itself: they name no
command.

The build of `render.yaml` installs the development dependencies too, which
`expressots build` and `tsc` are among: Render sets `NODE_ENV=production` for it.

### Moving a v4 project to the v5 API

`expressots upgrade` moves a v4 project to the v5 API of `@expressots/core` 5.
Alone, it shows what each module becomes, as a diff, and what blocks the rest: it
writes no file and runs none of the project's code. With `--write` it moves the
modules that are ready; the others stay on v4. The installed `@expressots/core` has
to be 4.6 or later. After each `--write`, install with the command it prints.

| In the project                                             | `@expressots/core` in `package.json` | v5's names come from    |
| ---------------------------------------------------------- | ------------------------------------ | ----------------------- |
| Some code is still v4                                      | `npm:@expressots/compat@^5.0.0`      | `@expressots/core/next` |
| Nothing of v4 is left, or it began with the preview of 4.6 | `^5.0.0`                             | `@expressots/core`      |

The run that moves the last v4 code goes to the second row by itself, and takes out
v4's packages that nothing uses. `new AppError(message, status, service)` and
`AppError.notFound()` are v4 code too: while one is left, compat stays, and a note names
its line. Its files compile only after the install it prints.
With npm that is `npm install "@expressots/core@^5.0.0"`: a plain `npm install` compares
versions only and keeps compat 5 in core's place. With pnpm, Yarn or Bun it is their plain
`install`. A project made with the 4.6
preview (`preview: "v5"`) gets there with `expressots upgrade --write`.

```bash
expressots upgrade                        # what would change, for every module
expressots upgrade UserModule             # one module; the others stay on v4
expressots upgrade --write                # change the files
expressots upgrade --without rate-limit   # accept losing middleware upgrade does not replace
expressots upgrade --json                 # one JSON object, for CI and agents
```

Each finding has a rule, a place and a fix. `BLOCKED` keeps its module on v4;
most fixes are valid v4, so you can make them with your tests still passing.
`CHANGED` can move, and a caller may notice. In the JSON, `module` is `"*"` when
a finding concerns every module, and absent when it concerns none. `docs`, and the
last line of the text, is the address where each rule is explained.

A module that shares a class or a request with a blocked one waits for it. The text
names the cause once, and the modules that wait: `WAITING  for FileModule: UserModule,
OrderModule`. `--json` has every finding, one for each pair, and there `waitsFor` names
the module that is waited for: findings without it are the ones to fix. Findings that
say the same of several files are one in the text, and one for each file in the JSON.

What the code becomes:

| v4                                                                                           | v5                                                                                                            |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `constructor(@inject(Users) private users: Users) {}`, `@inject(Users) private users: Users` | `private users = inject(Users)`                                                                               |
| `@provide(X)`                                                                                | `@provideSingleton()` if no field, constructor or injected class can keep a request's data, else `@provide()` |
| `CreateModule([…])`                                                                          | `createModule([…])`, with the event handlers v4 found by their import                                         |
| `@OnEvent(E)` and `IEventHandler`                                                            | `@onEvent(E)` and `EventHandler`, with v4's order written out                                                 |
| `IBootstrap`, `IShutdown`                                                                    | `Bootstrap`, `Shutdown`                                                                                       |
| `@Get("/:id") get(@param("id") id: string)`                                                  | `@GET("/:id", { params: z.object({ id: z.string() }) }) get({ params: { id } }: { params: { id: string } })`  |
| `@validatedBody(S) dto: T`, `@Http(202)`                                                     | `{ body: S, status: 202 }` on the route, and `{ body: dto }: { body: T }`                                     |
| `@RequireAuthentication()`, `@RequireRoles("admin")`, `@UseGuards(G)`, `@UseInterceptors(I)` | `{ guards: [requireAuth(), requireRoles("admin"), G], interceptors: [I] }`                                    |
| `IGuard.canActivate()`, `IInterceptor.intercept(context, next)`                              | `Guard.check()` answering true or false, `Interceptor.intercept()` where `next` is a function                 |
| `class App extends AppExpress` with its hooks                                                | `export const app = createApp([…], { prefix, authenticate, guards, middleware, maxBodySize })`                |
| `loadEnvSync(); void bootstrap(App);`                                                        | `import "./env";` first, then `void serve(app, { port })`                                                     |
| `this.setTrustProxy(1)` in `App`                                                             | `serve(app, { port, trustProxy: 1 })`                                                                         |
| `createTestApp(App)`                                                                         | `createTestApp(app)`                                                                                          |

- Path parameters and query values get a schema where the project has zod 3.24 or
  later: `id: number` becomes `z.coerce.number()`, so `/abc` answers 400. A query
  value is optional in its schema and in its type, so a handler that does not
  allow for a missing one is blocked until it does.
- `@POST` writes out v4's 201. A PUT, PATCH or DELETE with no `@Http()` gets
  `status: 204` if it returns a value, which v4 dropped; `notes` names those routes,
  and deleting the setting sends the value. `param-type`, `string-html` and
  `guard-status` name each answer that will differ.
- A guard class moves if it reads only the caller and the path. In it,
  `await principal.isAuthenticated()` becomes `principal !== undefined`, if v4's method
  asks only whether there is a caller. A question you move into `getUser()` belongs in
  `authenticate()` too, as does the look at the id: `upgrade` cannot check that. A guard
  that reads the caller and does not ask refuses an anonymous one first, with 401. An
  interceptor class moves if it calls `next.handle()` once and returns what it gives.
  v5 gives it the handler's errors, which v4 never did, so a `catch` around the call
  must end in `throw error`; it is named, since its code now runs for those too.
- Interceptors keep v4's order. v4 counts `@Interceptor({ priority })` only where the
  project calls `setupInterceptorsForExpress()`, and a `priority` field always. Where the
  code does not say whether the call runs, and the order depends on it,
  `express-interceptor` blocks and gives both orders.
- v4 ran interceptors before the guards, v5 runs them after. On a route with both, an
  interceptor no longer sees the callers a guard refuses, which `express-interceptor`
  names. To log or count those too, do it in a `middleware` of the route or of
  `createApp()`: v5 runs it before the guards.
- `this.setTrustProxy(<value>)` moves to `trustProxy` of `serve()` if it is the only one in
  the project, a plain statement directly in `globalConfiguration()` or
  `configureServices()`, and nothing before it can keep it from running. The value is fixed
  in the source: a number, `false`, a list of strings written in place, or a `const` that
  is such a number or `false`. Everything else is one `trust-proxy` finding, which comes
  first and names every use. `upgrade` suggests no value: a wrong one would trust a forged
  address.
- A value that reads `process.env` does not move, since the variable may change between
  v4's call and v5's start. Put a fixed value into the call that is safe everywhere the
  application runs, `false` if the places differ or in doubt, and run `upgrade` again. Once
  no module is left on v4, write the expression into `trustProxy` of `serve()` by hand, and
  make sure that the variable has its final value before `serve()` runs.
- Express's own `app.set("trust proxy", …)` is named too, and not converted: the two read
  some `X-Forwarded-For` headers differently. Take its line out once `setTrustProxy()` has
  the value.
- Guards keep v4's order on a route. `unknown-code` blocks where that order depends on
  a `priority` the code does not tell: the class or its base sets it in code, has a
  decorator on the field, or gives `this` to other code in its constructor.
- v5 runs the controller's guards before the route's. `guard-status` names each guard of
  a route, `@RequireRoles()` too, that v4 ran before one of the controller. To keep that
  order, move the controller's guard to **every** route of it: a route without it is open.
- A file may have several imports or statements on one line. Where two changes meet on
  it, `unknown-code` names the file: run your formatter on it, then `upgrade` again.
- An application with an authenticator denies by default, with
  `guards: [requireAuth()]`, and each route v4 left open says `public: true`.
- `package.json` gets `@expressots/micro` and loses the Express packages nothing
  imports any more, `tsconfig.json` its legacy decorator settings if nothing needs
  them, and `expressots.config.ts` gets `preview: "v5"`. Comments and order stay.
  `notes` says which file still uses a package that stays.

Some answers change that no finding names, in every project:

- A body that is broken JSON answers 400 with a problem document. v4 answered 500
  where `setErrorHandler()` is called without `problemJson: true`, and 400 with an HTML
  page where it is not called.
- The `content-type` of a JSON answer has no `charset=utf-8`. JSON is always UTF-8.
- Once no module is on v4, `OPTIONS` that is no preflight, as one without an `Origin`,
  answers 200 with `Allow`, where v4 with CORS answered 204. With `cors()` a preflight
  still gets 204.
- A body sent with `Content-Encoding: gzip` answers 400: v5 does not unpack bodies yet.
- The message of an `AppError` is in `detail`, and `title` has the name of the status,
  also where an exception filter of v4 had the message in `title`.
  What v4's filters added goes: `timestamp`, `service` and an object as `detail`.
- The JSON body `null` still answers 400, as a validation error (`EXP3003`) where v4
  said that the body could not be parsed.
- A body over 1 MB answers 413 where v4 was not told to read bodies, as in the two
  templates: v4 answered 400 there, to a body of any size.
- No answer has an `X-Powered-By`.
- A redirect written as a `Response` has no body. Express sent a line of text.
- No answer has an `ETag`, so `If-None-Match` gets the whole answer again, not 304.

While a module stays on v4, `src/app.ts` exports both halves: `App` with v4's
modules, and `app = createApp([…])` with the moved ones. `src/main.ts` serves both on
one port, `serve(app, { port, fallback: await v4.getRequestListener() })`, and v5
answers first. `trustProxy` of `serve()` is for the v5 half only, so `App` keeps its
`this.setTrustProxy()` until the last run. Fix a finding and run `upgrade --write`
again: the module joins the same `createApp()`, and the last run takes `App` and the
fallback away. Until then,
`mixed-state` and `v4-test` say what differs: a test of a moved route starts `app`,
not `App`. `check` and `inspect` cover both halves (`v4` in the JSON), `openapi` and
Studio only the v5 routes. A test that asks routes of both halves starts both, and
the last run asks you to take `fallback` out of it:

```typescript
import type { AddressInfo } from "node:net";
import { serve } from "@expressots/micro/node";
import { App, app } from "../src/app";

let server: Awaited<ReturnType<typeof serve>>;
beforeAll(async () => {
	server = await serve(app, {
		port: 0,
		fallback: await new App().getRequestListener(),
	});
});
afterAll(() => new Promise((done) => server.close(done)));

it("answers from both", async () => {
	const at = `http://localhost:${(server.address() as AddressInfo).port}`;
	expect((await fetch(`${at}/api/users/1`)).status).toBe(200); // on v5
	expect((await fetch(`${at}/api/orders`)).status).toBe(200); // still on v4
});
```

Express middleware that looks like authentication blocks with a warning: by its
name or package (`passport`, `express-jwt`, `requireLogin`), or because its code
in the project answers 401 or 403. So does a function of the project that can end
a request without passing it on: with a 404 or a redirect, whether or not it calls
`next()` as well, or with an error that a function it calls throws and nothing catches.
It may keep callers out, and `upgrade` cannot tell. What it cannot read, such as
`handlers[0]`, counts too, and so does the middleware of a package it does not know, as
`doorman()`: only those that ask nobody who they are do not count, such as `compression`,
`morgan`, `helmet`, `cors`, `cookie-parser`, `body-parser`, `multer` and
`express-rate-limit`. If one refuses nobody, take its call away in v4 first. That holds back ordinary middleware too: a
health answer, a maintenance page, a redirect to HTTPS, a cache, a rate limit or CORS
written by hand, and a `try` that hands its error to `next(error)`. A function that
calls `next()` on every way through and sends nothing itself, as a logger or one that
sets a header, does not count. v5 does not run any of them, so the routes that move would be open to anyone. Write an `Authenticator` first. `createApp()` then gets
`guards: [requireAuth()]`, and the routes the middleware covered are not marked
`public`. `--without <name>` accepts the loss, and `middleware-dropped` lists every
route that loses it. Without an `Authenticator` those routes stay on v4
(`auth-provider`), whatever `--without` says. A name `--without` does not know is refused.

v4 goes without a rate limit or a session whose package is missing. Where it is neither
installed nor named in `package.json`, nothing is lost: `express-middleware` then says
so as `CHANGED`, and what to write in v5 to have one.

When two routes match one request, v4 asks the controller imported last and v5 the
one listed first. Where that is another one, `shadowed-route` blocks and names both.
List v4's winner first, as in `CreateModule([DraftController, PageController])`: v4
does not go by the list, so its answers stay. A route v4 never reaches, as
`/users/me` after `/users/:id`, blocks too: delete it, or put it first in one
controller and look at its guards.

More that v5 would do without a word is named:

- A decorator of your own on a route blocks, since the method gets one object instead
  of its parameters.
- `auth-provider` quotes an `isAuthenticated()` that asks more than who the caller is,
  and an `isInRole()` that is more than a look in the list of roles. v5 calls neither:
  whom your `Authenticator` returns is signed in, with the roles it returns. For a
  suspended caller return `undefined`; no roles would still sign them in. Where
  `isAuthenticated()` only looks at who the caller is, it reminds you once that
  `authenticate()` returns `undefined` for every caller it answered no for.
- Where v4 signs callers in in more than one way, `middleware-dropped` names every route
  that a caller of another kind gets into: those that move, those `createApp()` has,
  written by hand or not, and those still on v4 that you have to write by hand. Where it
  cannot read a path or the guards, it names the module and the file, and you look there.
  A route with `public: true` and no guard is open to everyone, as it says, and not in the list.
  Do not deploy before each kind of caller has its role. Where v4's `isInRole()` lets an
  administrator into everything, give them a role only for the routes that asked for that
  role in v4, not for those a different check protected, as a session or a key.
- `no-v5-form` of `@FileUpload()` names `limits.fileSize`, also that of
  `Middleware.upload()`, and the status 201 where v4's route has them: write both by hand.
- `auth-provider` also names a `getUser()` that throws or answers itself, with the open
  routes: v4 refused that caller there too, and v5 asks nobody on a route with
  `public: true`. What must be refused on such a route goes in its own
  `middleware: [refuse]`, which runs before the guards. In the middleware of
  `createApp()`, compare a path in lower case: v5 matches `/api/ORDERS/` too.
- A controller that extends a class with guards has them in v4. The finding lists them
  and the routes; write them on the controller before you take `extends` away. A base
  class `upgrade` cannot follow, as in `extends Guarded(Base)`, or one of another
  package, blocks and says what to look for in it.
- A v4 name in a helper blocks the modules that use it, as does `lock(MyController)`
  where `lock()` calls `RequireRoles()`; where the call names no class, as in
  `all.forEach(lock)`, it blocks every module. So does a guard that returns `any`: v5 lets in
  for `true` alone, and v4 also did for `1` or a `GuardResult` that allows. Return
  `details.isStaff === true`.
- `env-order` names each line that reads `process.env` while its file is loaded, as
  `const IS_STRICT = process.env.STRICT !== "no"`. v4 ran it before `loadEnvSync()`,
  v5 after, so it now sees `.env`. A project whose `main.ts` imports `./env` first, as the
  starters do, has v5's order already; below the import of `app.ts` it blocks. `process["env"]` and an import of `node:process`
  under any name count too.

A module is ready only if the whole project, changed in memory, has no new type
error; otherwise `type-error` gives the v4 line and TypeScript's message.

A blocked module gets every finding that can be known now. A `type-error` may follow
once they are cleared, since only then is the module rewritten and compiled; `notes`
says so.

`--write` asks for every file it changes to be committed in git, and for
`expressots check` to pass. It then writes, and runs `check` on the result, on both
halves if some of it stays on v4. If that fails, or anything stops it, every file goes back byte for byte. It never installs:
run the install it prints, and then your tests.

In the JSON, `changes` lists each file's `edits` as whole lines: `line` is the
v4 line, `old` what goes (empty where lines are only added before it), `new`
what comes. A file with `created` is new. While a module stays on v4, `unfinished`
lists the files that hold code of both versions. After `--write`, `written` lists
the files.

Install the project's packages first: `unresolved-import` blocks every module
while an import leads nowhere, because `upgrade` reads types to find problems.

Exit status: `0` nothing is left to do by hand, `1` something is blocked, `2`
the command could not run, as with uncommitted changes, a syntax error (it names the
file and line), a project in which it finds no module (it says where it looked) or a
failing `check`.
With `1`, `--write` may still have moved the modules that were ready: `written`
lists the files. With `2`, no file has changed.

## Documentation

For guides, API reference, architecture patterns, and examples visit **[doc.expresso-ts.com](https://doc.expresso-ts.com)**.

## Contributing

Welcome to the ExpressoTS community. See the [Contributing Guide](https://github.com/expressots/expressots/blob/main/CONTRIBUTING.md) for how to get involved.

## Support the project

- [GitHub Sponsors](https://github.com/sponsors/expressots)
- [Star the organization](https://github.com/expressots) on GitHub
- [Discord](https://discord.com/invite/PyPJfGK)
- [Report an issue](https://github.com/expressots/expressots-cli/issues)

## License

MIT. See [LICENSE](./LICENSE.md).
