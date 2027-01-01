# @expressots/cli

## 5.1.0

### Minor Changes

- Release v5.1.0

### Patch Changes

- Updated dependencies
    - @expressots/shared@5.1.0

## 5.0.1

### Patch Changes

- aad4e6a: `check` of a v5 project still names the file, the line and the entry to write for a provider without `useClass`, `useValue` or `useFactory`, now that core stops the start with EXP1016 itself.
- 64942bd: - `check` of a v5 project finds an abstract class that is created itself, by `@provideSingleton()`, a list or `useClass`: a request answered 500 where it needs what the class leaves to its subclasses. It names the missing members and the entry to write (`EXP1016`).
    - It finds a listed class that inherits its routes and has no `@controller()`: they answered 404 (`EXP1016`).
    - It names the misspelt key and the line of a provider entry without `provide`, and the class or token of one that says no way to make it, also where there are several.
    - A function in `guards` or `interceptors` is found through a list with a name, too, and has a code and a place where the source does not show it. A function that makes a guard is told to be called, also where `new` takes it and the application starts with a guard of `undefined` (`EXP4006`).
    - The warning of a factory that gives a promise covers one that is not `async` itself: `useFactory: () => connect()`.
- 974d64f: `expressots check` answers only once the process it started has closed, also when the program could not be started or was stopped after its time. Before, it could go on working after its answer.
- 723fb15: - `expressots generate` refuses a `scaffoldPattern` it does not know, and names the four it does. It wrote files named `undefined.controller.ts`. It refuses a `--priority` that is no number too, where it wrote `priority: NaN`.
    - `expressots generate` onto an existing file, where the input ends without an answer to "Overwrite?" as with `</dev/null`, writes nothing, names the file and exits with 1. It ended with 130 and no word of why. A piped answer, as in `yes | expressots g dto user`, counts as before.
    - `expressots check` finds v4's API under the name of `@expressots/micro` (EXP4022) also where only `main.ts` imports it.
    - `expressots check` no longer prints the source of an event class that has no name, and no longer takes a variable such as `KEYBOARD` for a secret.
    - `expressots check`, `upgrade`, `studio` and `openapi` name the install command of the project's package manager where they still said npm. The fix of EXP4022 goes by the `packageManager` field too.
    - `expressots upgrade` takes the comments of v4's lifecycle methods away with the methods.
    - `expressots upgrade --write` stops the check it started when it is stopped itself, and a check that takes too long is stopped with every process it started, late ones too.
- 72fb682: - `expressots generate` refuses a name that no class or file can be made of, such as `1users` or `user.profile`, before it writes anything. It says what is allowed and gives a command that works. The same goes for `--event`.
    - `expressots generate handler` writes no `priority` unless you give one that is not the default (0 on v5, 100 on the v4 API). It wrote `priority: 10`.
    - `expressots upgrade` names the install and format commands of the project's package manager. It said `npm install` in projects with pnpm, Yarn or Bun too.
    - `expressots info` leaves out a line that has no value, instead of `Author: undefined`.
    - `expressots studio --src` never had an effect. It is still accepted, and a warning on stderr says so.
- da7cca3: `expressots containerize` writes smaller images, with less in them:

    - No image has an env file. In development, the compose file gives the application the files that `bootstrap()` reads.
    - `.dockerignore` leaves out `.pnpmrc` too, and the command says when a Dockerfile that it keeps names a registry token as `ARG` or `ENV`.
    - With npm and Yarn 1, the production image of a project with Studio leaves out Studio's agent.
    - A project without a lock file gets an install that works without one, for the package manager that `packageManager` in `package.json` names.
    - The compose file of production and staging has `stop_grace_period: 15s`, so that the application can finish its shutdown.
    - The files for Kubernetes, and the output, name the variables that the application requires.

    Run `expressots containerize --force` to write the files of a project again.

- 658b03c: `expressots costs` and `expressots scripts` do what they say, or say that they don't.

    - **Prices:** `costs estimate` and `costs compare` use the prices that `costs pricing` shows: your own list where it has the provider, the built-in ones otherwise. Text, markdown and JSON (`priceSource`) say where they come from. A list with a missing or wrong price is not used, and a warning names the field. `estimate` and `optimize` no longer need a `package.json`.
    - **No network:** the only source by default is `local`, your own file. `api` and `remote` stay valid in `~/.expressots/config.json`, but no list is online, so they are no longer asked unless you name them. A settings file with the old defaults, which `expressots templates` of CLI 4 wrote, counts as the new default.
    - **Your own file is read on every run.** It was kept for 6 hours, so an edited or deleted one went on with the old prices.
    - **`costs update`** checks your own file. It ends with exit code 1 when there is none, and says how to make one, or when it is not valid, and names the field. For an address in your settings it names the status or the network error.
    - **`costs compare`** shows what the cheapest provider saves against Heroku, and which one to take for simplicity or for control. These lines never appeared.
    - **`--format` and `--output`** work in every combination for `estimate` and `compare`, and JSON on stdout is only JSON.
    - **`--region` and `--service`** have no effect on any price. They stay accepted, with a warning on stderr, and so do `--format` and `--output` on the other actions.
    - **`scripts`** ends with the exit code of the first script that failed, and with 1 for a name that `package.json` does not have. The other scripts still run. Without a lock file it uses npm.

- e2bdcd1: `docker-setup.js`, which `expressots containerize` writes, also copies the packages that `overrides`, `resolutions`, or the `overrides` of `pnpm-workspace.yaml` take from a `file:` address. They kept a path of your machine, so `docker build` failed. Write the script again with `expressots containerize docker --force`.
- b1b8a94: Repairs of `llms`, `migrate`, `cicd` and `costs`.

    - **`expressots llms`** says on stderr what is wrong with an `expressots.config.ts` that names v5 and cannot be read. It printed the installed package's file without a word, which may be v4's. That file is still printed on stdout.
    - **`expressots migrate`** names one version of Railway's CLI, the one that the pipelines install, and numbers its steps without a gap. `--dry-run` calls the checklist by its name, `MIGRATION_CHECKLIST.md`.
    - **The CircleCI pipeline** uploads the coverage with Codecov's CLI, at a fixed version and with its SHA-256 checked, in place of the npm package `codecov`, which is deprecated. It still needs `CODECOV_TOKEN`, and a failed upload still does not stop the pipeline. An existing pipeline changes when you write it again: `expressots cicd generate --platform circleci --force`.
    - **`expressots costs optimize -p heroku`** advises a move only when the prices in use have a cheaper provider for your resources, and names that provider and the amount. It promised 40-60% with Railway, Render or Fly.io, whatever the prices.
    - **`expressots costs`** has the built-in prices of Fly.io, Railway, Cloud Run and Azure Container Apps per hour, as it calculates with them. They were for other units of time, so the estimates were too low. One vCPU with 1 GB and 10 GB of storage for a month:

        | Provider             | Before | Now    |
        | -------------------- | ------ | ------ |
        | Fly.io               | $1.51  | $8.20  |
        | Railway              | $7.67  | $32.48 |
        | Cloud Run            | $20.08 | $69.69 |
        | Azure Container Apps | $20.44 | $70.98 |

        The estimate of Railway also counts the CPU and every instance, and takes the plan's $5 for the first $5 of usage.

- Release v5.0.1
- Updated dependencies [e2bdcd1]
- Updated dependencies
    - @expressots/shared@5.0.1

## 5.0.0

### Major Changes

- 506faff: **`expressots new <name>` writes a v5 project.** `--compat` writes a v4 one, on `@expressots/compat`; `-t`, `-s`, `-e` and `--target` need it. With `-p` nothing is asked. `--preview` is no longer needed.

    - **Generators tell v4 from v5 by `package.json`:** a project with `@expressots/adapter-express`, with core 4.x or with `@expressots/compat` as its core is v4; any other with `@expressots/core` is v5. `check`, `dev`, `inspect`, `openapi` and `llms` go by the same rule. `preview: "v5"` in `expressots.config.ts` still wins. In a project with neither the adapter nor `@expressots/core`, `generate` writes nothing and says why.
    - Generated v5 code imports from `@expressots/core` with core 5, and from `@expressots/core/next` with 4.6.
    - **Removed: `expressots templates`.** `containerize`, `cicd` and `migrate` write their files without templates.
    - **Removed: `containerize --preset dev`.** `expressots containerize docker development` writes an image to develop in.
    - A v4 service from `generate service` imports its DTOs as types, so `expressots check` and `start` work with Bun, which failed with `Export named 'ICreateRequestDTO' not found`.
    - **`new` and `create` copy only from the templates tag of their own version.** A prerelease without its tag took the branch `feature/v4.0`; now it fails like a release, names the tag and says what to do.

- 41ad016: `expressots upgrade` writes for 5.0. While a project has v4 code, `package.json` asks for `npm:@expressots/compat@^5.0.0` under the name `@expressots/core`, and v5's names come from `@expressots/core/next`. The run that moves the last v4 code writes `@expressots/core` `^5.0.0`, imports from `@expressots/core`, and takes out v4's packages that nothing uses. Run the install command it prints after it: a plain `npm install` would keep compat. A project made with the 4.6 preview gets there with `expressots upgrade --write`.

    `check` and `upgrade` name each class with a custom scope, which 5.0 refuses (`EXP4013`), and its fix, without a start.

    `upgrade` no longer writes `cors({ origin: "*" })` for an application that named no origin: it says what to write if a page of another site calls it.

- 7a0bd5e: `@expressots/core` is v5, and v4's API is `@expressots/compat`.

    **A v4 application changes three lines in `package.json`, and its imports stay as they are:**

    ```diff
    -  "@expressots/core": "^4.6.0",
    -  "@expressots/adapter-express": "^4.6.0",
    -  "@expressots/shared": "^4.6.0",
    +  "@expressots/core": "npm:@expressots/compat@^5.0.0",
    +  "@expressots/adapter-express": "^5.0.0",
    +  "@expressots/shared": "^5.0.0",
    ```

    Set `@expressots/cli`, and `@expressots/studio` and `@expressots/studio-agent` where the project has them, to `^5.0.0` too.

    - **The first is forgotten:** the compiler names all three at `bootstrap`, `AppContainer`, `CreateModule` and `loadEnvSync`. With types unchecked, calling one or importing `@expressots/adapter-express` throws `EXP1012`. In an ES module Node stops at the name `EXP1012_core_is_not_v4`, and shows the fix beside it.
    - **The adapter stays at 4.x:** it brings a second copy of v4's core, and no package manager warns. `@OnEvent` handlers would be lost without a word, so the application does not start, and `expressots check` fails: `EXP4018`.

    Code that uses something 5.0.0 removed has to change too: `setEngine()` becomes `this.Middleware.render()`, and `SecurityContext`, which had no effect, goes. The notes of `@expressots/compat` 5.0.0 list what was removed.

    What changed in each package:

    - **core:** the root is what `@expressots/core/next` was, and `/next` stays as the same module. `createTestApp()` for v5 is in `/testing`. `/di`, `/render`, `/path-resolver` and the dependency on `reflect-metadata` are gone; `@expressots/micro` is the only dependency.
    - **compat:** has the API of `@expressots/core` 4.x without the exports and options that had no effect, and `/next` for v5 in the same project.
    - **adapter-express:** takes `@expressots/core` as a peer dependency. List it in your `package.json`.
    - **cli:** `expressots check` works with core 4.x, compat and v5, and reports `EXP4018` before it starts the application.
    - **All of them need Node.js 22 or newer.**

- a87296b: An application moved by `expressots upgrade` allows no other website until it names one, as `@expressots/compat` 5 does. `security()` and the presets `standard`, `api`, `minimal`, `web`, `spa` and `graphql` no longer become `cors({ origin: "*" })`: the report says so and shows how to name a website, `cors({ origin: "https://app.example.com" })` in the `middleware` of `createApp()`. What the application writes itself is kept: `cors: true`, `origin: "*"` or `true`, a list, a function. The presets `relaxed` and `development` stay open.

    `security` in the overrides of `applyPreset()` is merged with the preset's, as compat 5 does, so the report no longer leaves out the preset's helmet and rate limit.

### Minor Changes

- 532ea47: The images of `expressots containerize` install from a private registry, with npm, pnpm, Yarn and Bun, and in every preset. Each install has the settings of `.npmrc`, `.yarnrc`, `.yarnrc.yml` or `bunfig.toml`, the first one included. A token, as a variable such as `${NPM_TOKEN}` or in the file itself, comes to the build as a secret, and no layer or history of the image has it. The Dockerfile, the next steps, the compose files and the pipelines of `containerize` and `cicd` name the secret, and a build without it says what to set. A variable that the file marks as optional, such as `${NPM_TOKEN:-}` with Yarn 2 and later or `${NPM_TOKEN?}` with npm 11, is passed when it is set, and nothing stops without it. With Yarn 2 and later the token has to be a variable.

    A project without a token builds as before, with `docker build .`. For one with a token, run `expressots containerize --force` to write its files again.

- 032bfb0: The pipelines of `expressots cicd` and `expressots containerize` install from a private registry in every job, not only in the build of the image: lint, test, audit, build and end-to-end, on GitHub Actions, GitLab, CircleCI, Jenkins, Azure DevOps and Bitbucket, with npm, pnpm, Yarn and Bun. On GitHub, Jenkins and Azure DevOps only the steps that need the token get it; the others give it to every job by themselves. When it is in the settings file itself, a step writes that file from the secret `NPMRC`, readable by its user alone, and removes it after the install. A file of the checkout stays as it is.

    A project without a token gets the same pipelines as before. For one with a token, run `expressots cicd --force` or `expressots containerize --force` to write them again.

- 6fcdc8c: In a v5 project `expressots g s <feature> <method>` writes the controller, its DTO and, the first time, the module, but no use case any more: each route is one file less. The controller answers what the use case answered. `expressots g usecase <name>` writes a use case for a route that does more than one thing. Use cases that a project has stay as they are, and v4 projects still get one from `g s`.
- 52e44b1: **A smaller change in the v5 starter takes fewer steps, and its demo is stricter.**

    - `AGENTS.md` starts with one command that shows every file a small change needs.
    - The starter, its example and `expressots g s` for `post`, `put`, `patch` and `delete` write a route's options once, in a `const`, and take the handler's type from them: `Input<typeof Route>`. The DTO file of `g s` has the schemas and the answer, without types that repeat a schema.
    - The starter does not start when `ADMIN_TOKEN` and `MEMBER_TOKEN` are the same, and its text fields have a maximum length.

- c61683e: The files that `containerize`, `cicd` and `new` write have tighter defaults. Files that exist stay as they are until you write them again with `--force`.

    - **Env files:** `.dockerignore` keeps `.env` and `.env.*` out of the images in every folder, and lets `.env.example` in. An env file that `bootstrap()` gives another name is kept out by its path. The development image has only those that `bootstrap()` reads in development: `Dockerfile.development.dockerignore`, which 4.6.4 writes for some applications, is now there whenever development reads one, and `containerize --force` removes it when development reads none any more.
    - **Secrets and keys:** `.dockerignore` lists `.dev.vars`, `*.pem` and `*.key` in every folder too. A certificate that the application reads needs a line such as `!certs/ca.pem`.
    - **Development image:** it runs as `node`, or `bun` with Bun. On Linux, unless `id -u` prints 1000, run `export USER_ID=$(id -u)` before `docker compose up --build`, so that it can write to the mounted `src`.
    - **Pipelines:** GitHub workflows have `permissions: contents: read`, and a job names what it needs beyond that. `@railway/cli` and `codecov` are at an exact version. `cicd` refuses a `--branch`, `--docker-registry` or `--node-version` that cannot be one, and says what to give.
    - **v5 starter:** `.gitignore` lists `.env.*` too, and leaves `.env.example` in.

- 4e9db69: **The starter of `expressots new` is ExpressoTS 5's, no longer a preview.** It imports everything from `@expressots/core`, and its `expressots.config.ts` has no `preview: "v5"`. A project that has the line works as before.

    - `expressots new` ends with what to look at: `npm run dev`, `npm run studio`, the demo users' tokens in `.env`, and the README, with the commands of the project's package manager.
    - `expressots dev` no longer leaves an empty `dist`.

- 42073cb: `npm test` of a new v5 project also builds the application, starts `src/main.ts` as production does, sends it two requests and stops it. The project's `AGENTS.md` shows how to write a guard.

    `expressots containerize` leaves the folder of that build, `dist-test-*`, out of the image.

### Patch Changes

- 1efeb9b: The fix of `EXP1012` works with npm too. In a v4 project that has `@expressots/core` 5 installed, a plain `npm install` keeps it after `package.json` names `npm:@expressots/compat@^5.0.0`, because npm compares versions only. The error, the compiler's message, `expressots check` and `expressots upgrade` now give npm's command beside the line: `npm install @expressots/core@npm:@expressots/compat@5`. For pnpm, Yarn and Bun the line and an install are enough, as before. Where `package.json` and the installed core differ, `expressots upgrade` names core in the install command for the same reason.

    The CLI's README no longer promises that every registry token stays out of an image: keep the whole secret in a variable, and none in a comment.

- Release v5.0.0
- 98cbd6a: Five texts of `expressots upgrade` now work when they are followed as printed. What `--write` writes is the same.

    - **`@FileUpload()`:** the printed upload handler refuses what is not one file with 400, before it looks at the size. The text also says that v4 refuses files in other fields and v5 does not. A `@request()` beside `@FileUpload()` no longer gets a fix of its own.
    - **`req.session`:** v5 has no session of its own, and the fix says so: keep the controller on v4, or keep the state in a service, by the caller's id.
    - **An interceptor that reads the context:** the fix gives the order that works. Take that out, run `upgrade --write`, then put it back in v5's form.
    - **A test of both halves:** the text says that the last run blocks until `fallback` and v4's class are out of the test.

    The upload example in the README of `@expressots/core` has the same check.

- cc57f1e: `expressots check` answers habits from NestJS, Express and v4 in a v5 project with the v5 way, where it printed a JavaScript error before.

    - A decorator on a parameter, as in `create(@Body() dto)`: the fix shows the schema in the route's options and `create({ body }: Input<typeof Create>)`, with the project's own path and names. `@Inject()` in a constructor is answered with `inject()`.
    - A name that `@expressots/core` lacks, as `Injectable`, `Module`, `UseGuards` or `AppExpress`: the message names it, and says what to write in its place. The fix has the project's own guards, roles, status, schema and interceptors, in one list of guards and one of interceptors with those the route or the controller has already. `requireAuth()` stands for `AuthGuard`, `AuthenticatedGuard`, `RequireAuth` and `RequireAuthentication` alone; every other guard keeps its name, and the fix says what a v5 guard is.
    - `createModule({ controllers: [X] })`: the fix is the one list, with the project's classes.
    - A function listed as a guard or an interceptor: the fix is the object, `{ name, check }` or `{ name, intercept }`.
    - `@onEvent()` on a method: the fix is a class with `handle(event)`.

- 636eaf3: `expressots check` names the wiring mistakes of a v5 project that the start lets pass, each with its class or token, the file, why, and the fix as code.

    - It fails for a class with routes and no `@controller()`, a provider without `useClass`, `useValue` or `useFactory` or with one misspelt (`EXP1016`, new), a constructor with a required parameter (`EXP1002`) and a `status` no response can have (`EXP4006`).
    - It warns of a controller without a route, a factory that gives a promise and a provider's unknown key (`EXP1016`).
    - An error thrown in a constructor or a factory names the class or the token.
    - `@expressots/compat` left in the place of `@expressots/core` after an upgrade is `EXP4022` (new), with the command that corrects it.

    `createModule([UserController], [UserService])` is answered with the one list to write, no longer with `has no option "0"`.

- 0a77d2f: `expressots check` names five more mistakes of a v5 project that nothing showed until a request, or ever, each with its place, why, and the fix as code.

    - It warns of a class with `@onEvent()` that no module lists: it never hears its event (`EXP4002`).
    - It fails for a path and a schema that do not fit: a `params` schema with a field the path does not have, a `body` schema on a `GET`, and `/{id}` in place of `/:id`. It warns of a parameter twice in one path (`EXP4006`).
    - It fails for a handler that cannot be called: a static or `#private` method, a getter, or one named by a symbol (`EXP1016`).
    - It fails for a route handler that changes its frozen controller, (`EXP1010`). The fix is a local variable for what comes from the request, and a provider for what all requests share, such as a count. Where `check` cannot tell, it gives both, the local variable first. In a method that is no route it warns.
    - It warns of a method with nearly the name of `bootstrap()` or `shutdown()`, or NestJS's name for it (`EXP1016`).

- 9e383c7: Every `expressots` command ends on Node 24 and 26. Before, `process.exit()` could now and then hang there, because of a problem in Node itself (nodejs/node#64274).
- 301d9ec: `check` and `upgrade` say that 5.0 refuses a class with a custom scope, not only that it refuses to start with one (`EXP4013`).
- 7562fd0: `expressots new` and `expressots create` download templates with `degit` 3.10.1 instead of 2.8.6.

    - They no longer need `git` on the machine, unless it is behind a proxy.
    - A template folder that is missing under the requested tag is an error, `MISSING_SUBDIR`, instead of an empty project.
    - An archive in the cache that is damaged is downloaded again.
    - The cache is in the usual folder of the system, such as `~/.cache/degit` on Linux. `~/.degit` is no longer used and can be deleted.
    - `degit` is loaded only when a template is fetched, so the other commands do not wait for it.

- 7406c9f: **`expressots dev` reads `.env` in a v5 project**, as the starter's `npm run dev` does. On Node a new project stopped with `EXP4008`, because its tokens are in that file. A variable already set in the shell wins, a missing file is no error, and a `NODE_ENV` in the file is kept. A change of `.env` does not restart the application: press Enter. A v4 project loads its files itself, as before.

    `expressots prod` finds the build of a v5 project, `dist/main.js`; it looked for `dist/src/main.js`. It gives Node no `.env`: the platform sets the variables.

- 4781f7e: The CLI says what is wrong with a call, a folder or an install, and the line that corrects it.

    - It brings a TypeScript of its own (`^5.9.3`) and uses it where the project has none, or has TypeScript 7, which lacks the API that reads `expressots.config.ts`. `check`, `generate`, `build` and `openapi` ended with `Cannot read properties of undefined (reading 'fileExists')`. With TypeScript 7 in the project, `check` still finds the controllers that no module lists, and `upgrade` runs.
    - A misspelt option is named with the corrected call, and `generate` without a name says what to type.
    - Packages that are not installed, a missing `expressots.config.ts`, and `prod` without a build each name their fix.
    - `check` fails on a Node.js that is too old for the project, and names the lowest that works.

- 1134722: The images of `expressots containerize` leave out every `.npmrc`, `.yarnrc`, `.yarnrc.yml` and `bunfig.toml`, in each folder and of each package manager, but for the root's file that the install reads. That one stays out too when it has a token in plain text, also in a comment: the build gets it as a secret. With Yarn 2 and later, which needs its file for every command, `containerize` stops and says what to change. `docker-setup.js` packs a local package without these files.

    Files that exist stay as they are: run `expressots containerize --force` to write them again. An image that was built before may have a token in it, so replace a token that was in one of these files.

- f6820fb: **A coding agent needs one step less in the v5 starter.** `AGENTS.md` says what `npm test` covers; only `npm run dev` and `.env` are left out. The example shows how a test sends a header and where the tokens come from, and the reading command includes `jest.config.ts` and `.env.example`.
- 7537f78: `expressots studio --no-browser` starts Studio without opening a browser. Before, it ended with "Unknown command".
- 3039c45: They find files with `glob` 15 instead of 14. The files found are the same. An installation has two packages fewer: `glob` no longer needs `minipass` and `lru-cache`.
- a87296b: A new project asks for Node.js 22.15 or newer, which the OpenTelemetry packages of Studio need. On an older 22 the install printed 75 `EBADENGINE` warnings. The packages of ExpressoTS still run on every Node.js 22.
- a87296b: A project made with `expressots new --compat` starts without the warning EXP4021. Its `src/app.ts` says that no other website may read the answers, `security: { cors: { origin: [] } }`, and a comment shows how to allow one.
- 64f5cb2: A project installed on 4.6 moves to 5.0 with a plain `npm install`, with `node_modules` and the lock file in place. `npm install` stopped with `ERESOLVE` when the project had ExpressoTS Studio and only some of its packages moved: the optional peers between the adapter, `@expressots/studio-agent` and core refused 4.x, as did that of `@expressots/micro`. They accept it now. The adapter still needs core 5, and an adapter below 5 beside `@expressots/compat` 5 is still refused with `EXP4018`.

    To try a release candidate in such a project with npm, set every `@expressots/*` package to it and run `npm install --legacy-peer-deps` once: the installed `@expressots/studio-agent` 4 accepts 5.0.0 and none of its candidates. `expressots upgrade --write` of a candidate prints that command.

- 9bbc9ae: `expressots openapi` and the texts about `rateLimit()` say more exactly what they do:

    - In a v5 project `openapi` also stops when a route's path holds a secret from the environment, and the message shows the variable's name in its place. It knows more names: salts, seeds, signing names, `AUTH`, `BEARER` and names like `STRIPE_SK`. The README lists them.
    - `openapi` stops with the reason and the fix when `expressots.config.ts` does not load. It took such a project for v4 and installed Studio.
    - The README says that the document shows guards only, and that `x-guarded` does not say what a guard decides.
    - The warning of `rateLimit()`, the README and `llms.txt` say what to do where no client address is known: on Bun and Deno start the application with `serve()`, on Workers use the platform's own rate limiting.

- d340d5a: `inspect` and `check` say who can call a route as a request finds it. `inspect` prints the guards that run on it, also where it is marked `{ public: true }`, and `public` only where none does. The number of public routes in both, and `public` in `check --json`, counts the routes no guard runs on, marked or not. `inspect --json` is unchanged: `public` of a route there is the mark.

    `upgrade --help` names `--write`, the main help and `resources` say that `inspect` loads a v5 application, and the options and schematics that only v4 projects have are marked. `studio --help` says that `--src` has no effect.

- cf76b78: `expressots upgrade` keeps the body limit v4 had where `parse()` is called twice, or after `applyPreset()`: v4 keeps the first call's parsers, and `upgrade` wrote `maxBodySize` from the last one, so larger bodies would have got a 413. Where an `AppError` has v4's service argument or comes from a static as `AppError.notFound()`, it keeps `@expressots/compat` and names the line: the code did not compile after the last install. It takes `--without` more than once, no longer asks again to copy a class only the authenticator uses, and its fixes for string tokens, class-validator classes and tests that use `baseUrl` work as written. Where v4 signs callers in in more than one way, `upgrade` now names every route a further kind of caller gets into, also in modules written by hand, says to give each kind its role before you deploy, and names `limits.fileSize` and the status 201 for `@FileUpload()`. For a route that returns a `Buffer` it no longer says that the content type goes, which v5 keeps, but that the `Content-Length` does.
- 3e014b1: `expressots upgrade` knows that `@Interceptor({ priority })` always counts in a project on `@expressots/compat`, and keeps the order its interceptors run in.
- a87296b: `expressots upgrade` and `expressots check` say what is wrong in a project whose `@expressots/micro` is `npm:@expressots/compat@…`, as the CLI of 4.6 wrote it, and give the install command of the project's package manager: `npm install "@expressots/micro@^5.0.0"`. `check` answered `Class extends value undefined is not a constructor or null`; it is `EXP4022` now. The README of `@expressots/compat` names `@expressots/cli`, `@expressots/studio` and `@expressots/studio-agent` among the packages that go to `^5.0.0`.
- 4429bb1: `expressots upgrade`: the finding `agents-file` names both files that take the place of v4's `AGENTS.md`: the v5 template's `AGENTS.md` and `docs/agents.md`, which holds what only some changes need. `expressots new` writes both.
- a87296b: The report of `expressots upgrade` names what v5 does not have yet: `ETag`, and request bodies sent with `Content-Encoding`, which answer 400. Where v4 had CORS it also says that `OPTIONS` answers 200 with `Allow` in place of 204.
- 29c6a7d: `expressots upgrade` reports when the limit for JSON bodies or forms gets larger. v4 had one for each, v5 has one for both, `maxBodySize`, and the larger one is written there. It also names the cause where v4's CORS has a RegExp as `origin`, which `cors()` of v5 does not take, and prints the function to write in its place. It said before only that the rewritten code does not compile.
- e266977: `expressots upgrade` writes a test of v4 for core 5, so a project whose modules have all moved no longer keeps `@expressots/compat` for its tests alone. `setupExpressoTSMatchers()` goes where no test uses a matcher, and so do `autoCleanup: false` and `shutdown: true`. A test that uses more stays as it is, and the finding `v4-test` says what to write instead.

    - `empty-get` blocks a GET that can return `null` through a promise of a library's own class, as Prisma's `findUnique()`. It moved without a finding, and an unknown id got 200 with `null` where v4 answered 404.
    - A test that reads `container` or `port` of `createTestApp()` keeps `@expressots/compat`.
    - `guard-status` says which anonymous callers got 403 with 4.x and with `@expressots/compat` 5.
    - A rate limit no longer blocks where `express-rate-limit` is neither installed nor named in `package.json`: v4 limits nothing there, so nothing is lost. `express-middleware` says so as `changed`, with the `rateLimit()` to write for v5. `session()` and `headers: "lusca"` are treated alike. Where `package.json` names the package and it is not installed, it blocks and says why.
    - `express-middleware` says when `helmet` is not installed, since v4 sends none of its headers then.
    - `event-options` says that v5 has no `EventRecorder`, and `v4-test` what to do with a value a test makes itself, as a random secret.

- 42073cb: The links to the docs lead to the pages of ExpressoTS 5: `/docs/framework/…`, and `/docs/prologue/migrate-to-v5`, which `expressots upgrade` prints. The old addresses redirect.

    - **cli:** `expressots new` writes the folder `templates/starter`, which was `templates/v5-preview`. A project from `npx degit expressots/templates/v5-preview` needs the new name; a released CLI takes the templates of its own version and works as before. The starter's `docs/agents.md` says which bodies a schema checks, and how a route takes raw bytes.
    - **core:** `llms.txt` says the same.

- 340b14e: v5: more failures name their fix, and more mistakes stop the start.

    Refused at start, each with a code, `requestedBy`, `why` and `fix`:

    - Options `createModule()` and `serve()` do not have, and a `port`, `fallback`, application or options of the wrong kind. `toNodeHandler()` refuses `port`, `hostname`, `studio` and `shutdown`, and names `serve()`.
    - `guards`, `interceptors`, `middleware`, `body`, `params`, `query` or `headers` that is written but undefined: nearly always two files that import each other, and the text says so. The same for `inject()`, a module or an entry of a module.
    - `guards`, `interceptors` and `middleware` that are no list, entries without `check()` or `intercept()`, and a schema that is no Standard Schema.
    - A route that can never answer, because an earlier one with a parameter takes all its requests: list `/users/me` before `/users/:id` (EXP1009). For the same route twice: delete one or change its path. Only a route that nothing can reach is refused.
    - `@controller` and `@GET` without `()` or a path, `requireRoles()` without a role, a role `defineRoles()` does not have, `anyGuards()` of what is no guard, and `on()` or `@onEvent()` without an event or a handler.

    An error's own text is part of a 500 only when the environment is `development` or `test`.

    `serve({ shutdown: { timeout } })` with a wrong timeout throws EXP4006, no longer a `RangeError`. An instance as `authenticate` is EXP1007, no longer EXP1001. A misspelled option is answered with the list of options. An option that is refused, `maxBodySize` too, is told by its name and its kind.

    `expressots generate` puts a new v5 route in front of the one that would take its requests, `/users/me` before `/users/:id`. Where the modules come in the other order it writes nothing and names the change to `createApp()`.

    `expressots upgrade` blocks a route that v4 never reaches, because an earlier one takes all its requests (`shadowed-route`), and names both. It does not reorder routes.

- 035cb79: v5 is no longer called a preview.

    - **core, compat:** `FrameworkErrorCodeInfo` has no `preview` field any more, and no entry of `frameworkErrorCodes` carries it: every code is stable. Code that read `preview` can drop it.
    - **core:** `llms.txt` lists every error code a v5 project can meet, with what to do about it.
    - **cli:** `expressots check --help` says "v5 project". The v5 starter's `docs/agents.md` has the same list of codes, and the first command in its `AGENTS.md` also works in a project without the sample's `src/audit`.
    - **micro, adapter-express, studio-agent:** the README files and a type's comment name `@expressots/core`, not `@expressots/core/next`.

- b26f4e4: The texts that a developer or a coding agent works from say what the code does.

    - **core:** `llms.txt` says that `serve()` opens no port and rejects with EXP4003 when a provider's `bootstrap()` fails, and that only an exported handler answers 503. It has better fixes for EXP1003, EXP2005 and EXP3003, and no longer lists the codes of `@expressots/auth`, which is not on npm.
    - **cli:** a new project's `docs/agents.md` says the same, and explains events, middleware, values from a factory and `anyGuards()`. Its README says that you list an `@onEvent` handler in a module yourself. The help of `generate --priority` says what it orders: an event handler, or a v4 interceptor; lower runs first.

- 7d63793: **A v5 application whose `NODE_ENV` is not set now runs as production**, on Node, Bun and Deno too, as it already did on Cloudflare Workers and AWS Lambda. If you run v5 without `NODE_ENV`, you see general error texts, JSON log lines and no development warnings, and Studio does not start by itself. To get the details back while you develop, set `NODE_ENV=development`, for example in `.env`.

    - Only a written `development` or `test`, in `NODE_ENV` or in the `environment` option, shows details. An empty `NODE_ENV` counts as not set.
    - Test runners that do not set `NODE_ENV`, such as `node --test` and `deno test`, see production's texts too, unless the test uses `createTestApp()`.
    - `expressots dev` sets `development` for a v5 project when `NODE_ENV` is not set, and `expressots check` goes on naming unguarded routes.
    - v4 applications (`@expressots/compat`, `@expressots/adapter-express`) keep their rule: not set is development.

- Updated dependencies
- Updated dependencies [3e014b1]
- Updated dependencies [7bcb713]
    - @expressots/shared@5.0.0

## 5.0.0-rc.2

### Major Changes

- Release v5.0.0-rc.2

### Patch Changes

- 301d9ec: `check` and `upgrade` say that 5.0 refuses a class with a custom scope, not only that it refuses to start with one (`EXP4013`).
- 1134722: The images of `expressots containerize` leave out every `.npmrc`, `.yarnrc`, `.yarnrc.yml` and `bunfig.toml`, in each folder and of each package manager, but for the root's file that the install reads. That one stays out too when it has a token in plain text, also in a comment: the build gets it as a secret. With Yarn 2 and later, which needs its file for every command, `containerize` stops and says what to change. `docker-setup.js` packs a local package without these files.

    Files that exist stay as they are: run `expressots containerize --force` to write them again. An image that was built before may have a token in it, so replace a token that was in one of these files.

- 3039c45: They find files with `glob` 15 instead of 14. The files found are the same. An installation has two packages fewer: `glob` no longer needs `minipass` and `lru-cache`.
- 64f5cb2: A project installed on 4.6 moves to 5.0 with a plain `npm install`, with `node_modules` and the lock file in place. `npm install` stopped with `ERESOLVE` when the project had ExpressoTS Studio and only some of its packages moved: the optional peers between the adapter, `@expressots/studio-agent` and core refused 4.x, as did that of `@expressots/micro`. They accept it now. The adapter still needs core 5, and an adapter below 5 beside `@expressots/compat` 5 is still refused with `EXP4018`.

    To try a release candidate in such a project with npm, set every `@expressots/*` package to it and run `npm install --legacy-peer-deps` once: the installed `@expressots/studio-agent` 4 accepts 5.0.0 and none of its candidates. `expressots upgrade --write` of a candidate prints that command.

- Updated dependencies
    - @expressots/shared@5.0.0-rc.2

## 5.0.0-rc.1

### Major Changes

- 506faff: **`expressots new <name>` writes a v5 project.** `--compat` writes a v4 one, on `@expressots/compat`; `-t`, `-s`, `-e` and `--target` need it. With `-p` nothing is asked. `--preview` is no longer needed.

    - **Generators tell v4 from v5 by `package.json`:** a project with `@expressots/adapter-express`, with core 4.x or with `@expressots/compat` as its core is v4; any other with `@expressots/core` is v5. `check`, `dev`, `inspect`, `openapi` and `llms` go by the same rule. `preview: "v5"` in `expressots.config.ts` still wins. In a project with neither the adapter nor `@expressots/core`, `generate` writes nothing and says why.
    - Generated v5 code imports from `@expressots/core` with core 5, and from `@expressots/core/next` with 4.6.
    - **Removed: `expressots templates`.** `containerize`, `cicd` and `migrate` write their files without templates.
    - **Removed: `containerize --preset dev`.** `expressots containerize docker development` writes an image to develop in.
    - A v4 service from `generate service` imports its DTOs as types, so `expressots check` and `start` work with Bun, which failed with `Export named 'ICreateRequestDTO' not found`.
    - **`new` and `create` copy only from the templates tag of their own version.** A prerelease without its tag took the branch `feature/v4.0`; now it fails like a release, names the tag and says what to do.

- 41ad016: `expressots upgrade` writes for 5.0. While a project has v4 code, `package.json` asks for `npm:@expressots/compat@^5.0.0` under the name `@expressots/core`, and v5's names come from `@expressots/core/next`. The run that moves the last v4 code writes `@expressots/core` `^5.0.0`, imports from `@expressots/core`, and takes out v4's packages that nothing uses. Run the install command it prints after it: a plain `npm install` would keep compat. A project made with the 4.6 preview gets there with `expressots upgrade --write`.

    `check` and `upgrade` name each class with a custom scope, which 5.0 refuses (`EXP4013`), and its fix, without a start.

    `upgrade` no longer writes `cors({ origin: "*" })` for an application that named no origin: it says what to write if a page of another site calls it.

- 7a0bd5e: `@expressots/core` is v5, and v4's API is `@expressots/compat`.

    **A v4 application changes three lines in `package.json`, and its imports stay as they are:**

    ```diff
    -  "@expressots/core": "^4.6.0",
    -  "@expressots/adapter-express": "^4.6.0",
    -  "@expressots/shared": "^4.6.0",
    +  "@expressots/core": "npm:@expressots/compat@^5.0.0",
    +  "@expressots/adapter-express": "^5.0.0",
    +  "@expressots/shared": "^5.0.0",
    ```

    Set `@expressots/cli`, and `@expressots/studio` and `@expressots/studio-agent` where the project has them, to `^5.0.0` too.

    - **The first is forgotten:** the compiler names all three at `bootstrap`, `AppContainer`, `CreateModule` and `loadEnvSync`. With types unchecked, calling one or importing `@expressots/adapter-express` throws `EXP1012`. In an ES module Node stops at the name `EXP1012_core_is_not_v4`, and shows the fix beside it.
    - **The adapter stays at 4.x:** it brings a second copy of v4's core, and no package manager warns. `@OnEvent` handlers would be lost without a word, so the application does not start, and `expressots check` fails: `EXP4018`.

    Code that uses something 5.0.0 removed has to change too: `setEngine()` becomes `this.Middleware.render()`, and `SecurityContext`, which had no effect, goes. The notes of `@expressots/compat` 5.0.0 list what was removed.

    What changed in each package:

    - **core:** the root is what `@expressots/core/next` was, and `/next` stays as the same module. `createTestApp()` for v5 is in `/testing`. `/di`, `/render`, `/path-resolver` and the dependency on `reflect-metadata` are gone; `@expressots/micro` is the only dependency.
    - **compat:** has the API of `@expressots/core` 4.x without the exports and options that had no effect, and `/next` for v5 in the same project.
    - **adapter-express:** takes `@expressots/core` as a peer dependency. List it in your `package.json`.
    - **cli:** `expressots check` works with core 4.x, compat and v5, and reports `EXP4018` before it starts the application.
    - **All of them need Node.js 22 or newer.**

- Release v5.0.0-rc.1
- a87296b: An application moved by `expressots upgrade` allows no other website until it names one, as `@expressots/compat` 5 does. `security()` and the presets `standard`, `api`, `minimal`, `web`, `spa` and `graphql` no longer become `cors({ origin: "*" })`: the report says so and shows how to name a website, `cors({ origin: "https://app.example.com" })` in the `middleware` of `createApp()`. What the application writes itself is kept: `cors: true`, `origin: "*"` or `true`, a list, a function. The presets `relaxed` and `development` stay open.

    `security` in the overrides of `applyPreset()` is merged with the preset's, as compat 5 does, so the report no longer leaves out the preset's helmet and rate limit.

### Minor Changes

- 532ea47: The images of `expressots containerize` install from a private registry, with npm, pnpm, Yarn and Bun, and in every preset. Each install has the settings of `.npmrc`, `.yarnrc`, `.yarnrc.yml` or `bunfig.toml`, the first one included. A token, as a variable such as `${NPM_TOKEN}` or in the file itself, comes to the build as a secret, and no layer or history of the image has it. The Dockerfile, the next steps, the compose files and the pipelines of `containerize` and `cicd` name the secret, and a build without it says what to set. A variable that the file marks as optional, such as `${NPM_TOKEN:-}` with Yarn 2 and later or `${NPM_TOKEN?}` with npm 11, is passed when it is set, and nothing stops without it. With Yarn 2 and later the token has to be a variable.

    A project without a token builds as before, with `docker build .`. For one with a token, run `expressots containerize --force` to write its files again.

- 032bfb0: The pipelines of `expressots cicd` and `expressots containerize` install from a private registry in every job, not only in the build of the image: lint, test, audit, build and end-to-end, on GitHub Actions, GitLab, CircleCI, Jenkins, Azure DevOps and Bitbucket, with npm, pnpm, Yarn and Bun. On GitHub, Jenkins and Azure DevOps only the steps that need the token get it; the others give it to every job by themselves. When it is in the settings file itself, a step writes that file from the secret `NPMRC`, readable by its user alone, and removes it after the install. A file of the checkout stays as it is.

    A project without a token gets the same pipelines as before. For one with a token, run `expressots cicd --force` or `expressots containerize --force` to write them again.

- 6fcdc8c: In a v5 project `expressots g s <feature> <method>` writes the controller, its DTO and, the first time, the module, but no use case any more: each route is one file less. The controller answers what the use case answered. `expressots g usecase <name>` writes a use case for a route that does more than one thing. Use cases that a project has stay as they are, and v4 projects still get one from `g s`.
- 52e44b1: **A smaller change in the v5 starter takes fewer steps, and its demo is stricter.**

    - `AGENTS.md` starts with one command that shows every file a small change needs.
    - The starter, its example and `expressots g s` for `post`, `put`, `patch` and `delete` write a route's options once, in a `const`, and take the handler's type from them: `Input<typeof Route>`. The DTO file of `g s` has the schemas and the answer, without types that repeat a schema.
    - The starter does not start when `ADMIN_TOKEN` and `MEMBER_TOKEN` are the same, and its text fields have a maximum length.

- c61683e: The files that `containerize`, `cicd` and `new` write have tighter defaults. Files that exist stay as they are until you write them again with `--force`.

    - **Env files:** `.dockerignore` keeps `.env` and `.env.*` out of the images in every folder, and lets `.env.example` in. An env file that `bootstrap()` gives another name is kept out by its path. The development image has only those that `bootstrap()` reads in development: `Dockerfile.development.dockerignore`, which 4.6.4 writes for some applications, is now there whenever development reads one, and `containerize --force` removes it when development reads none any more.
    - **Secrets and keys:** `.dockerignore` lists `.dev.vars`, `*.pem` and `*.key` in every folder too. A certificate that the application reads needs a line such as `!certs/ca.pem`.
    - **Development image:** it runs as `node`, or `bun` with Bun. On Linux, unless `id -u` prints 1000, run `export USER_ID=$(id -u)` before `docker compose up --build`, so that it can write to the mounted `src`.
    - **Pipelines:** GitHub workflows have `permissions: contents: read`, and a job names what it needs beyond that. `@railway/cli` and `codecov` are at an exact version. `cicd` refuses a `--branch`, `--docker-registry` or `--node-version` that cannot be one, and says what to give.
    - **v5 starter:** `.gitignore` lists `.env.*` too, and leaves `.env.example` in.

- 4e9db69: **The starter of `expressots new` is ExpressoTS 5's, no longer a preview.** It imports everything from `@expressots/core`, and its `expressots.config.ts` has no `preview: "v5"`. A project that has the line works as before.

    - `expressots new` ends with what to look at: `npm run dev`, `npm run studio`, the demo users' tokens in `.env`, and the README, with the commands of the project's package manager.
    - `expressots dev` no longer leaves an empty `dist`.

- 42073cb: `npm test` of a new v5 project also builds the application, starts `src/main.ts` as production does, sends it two requests and stops it. The project's `AGENTS.md` shows how to write a guard.

    `expressots containerize` leaves the folder of that build, `dist-test-*`, out of the image.

### Patch Changes

- cc57f1e: `expressots check` answers habits from NestJS, Express and v4 in a v5 project with the v5 way, where it printed a JavaScript error before.

    - A decorator on a parameter, as in `create(@Body() dto)`: the fix shows the schema in the route's options and `create({ body }: Input<typeof Create>)`, with the project's own path and names. `@Inject()` in a constructor is answered with `inject()`.
    - A name that `@expressots/core` lacks, as `Injectable`, `Module`, `UseGuards` or `AppExpress`: the message names it, and says what to write in its place. The fix has the project's own guards, roles, status, schema and interceptors, in one list of guards and one of interceptors with those the route or the controller has already. `requireAuth()` stands for `AuthGuard`, `AuthenticatedGuard`, `RequireAuth` and `RequireAuthentication` alone; every other guard keeps its name, and the fix says what a v5 guard is.
    - `createModule({ controllers: [X] })`: the fix is the one list, with the project's classes.
    - A function listed as a guard or an interceptor: the fix is the object, `{ name, check }` or `{ name, intercept }`.
    - `@onEvent()` on a method: the fix is a class with `handle(event)`.

- 636eaf3: `expressots check` names the wiring mistakes of a v5 project that the start lets pass, each with its class or token, the file, why, and the fix as code.

    - It fails for a class with routes and no `@controller()`, a provider without `useClass`, `useValue` or `useFactory` or with one misspelt (`EXP1016`, new), a constructor with a required parameter (`EXP1002`) and a `status` no response can have (`EXP4006`).
    - It warns of a controller without a route, a factory that gives a promise and a provider's unknown key (`EXP1016`).
    - An error thrown in a constructor or a factory names the class or the token.
    - `@expressots/compat` left in the place of `@expressots/core` after an upgrade is `EXP4022` (new), with the command that corrects it.

    `createModule([UserController], [UserService])` is answered with the one list to write, no longer with `has no option "0"`.

- 0a77d2f: `expressots check` names five more mistakes of a v5 project that nothing showed until a request, or ever, each with its place, why, and the fix as code.

    - It warns of a class with `@onEvent()` that no module lists: it never hears its event (`EXP4002`).
    - It fails for a path and a schema that do not fit: a `params` schema with a field the path does not have, a `body` schema on a `GET`, and `/{id}` in place of `/:id`. It warns of a parameter twice in one path (`EXP4006`).
    - It fails for a handler that cannot be called: a static or `#private` method, a getter, or one named by a symbol (`EXP1016`).
    - It fails for a route handler that changes its frozen controller, (`EXP1010`). The fix is a local variable for what comes from the request, and a provider for what all requests share, such as a count. Where `check` cannot tell, it gives both, the local variable first. In a method that is no route it warns.
    - It warns of a method with nearly the name of `bootstrap()` or `shutdown()`, or NestJS's name for it (`EXP1016`).

- 9e383c7: Every `expressots` command ends on Node 24 and 26. Before, `process.exit()` could now and then hang there, because of a problem in Node itself (nodejs/node#64274).
- 7562fd0: `expressots new` and `expressots create` download templates with `degit` 3.10.1 instead of 2.8.6.

    - They no longer need `git` on the machine, unless it is behind a proxy.
    - A template folder that is missing under the requested tag is an error, `MISSING_SUBDIR`, instead of an empty project.
    - An archive in the cache that is damaged is downloaded again.
    - The cache is in the usual folder of the system, such as `~/.cache/degit` on Linux. `~/.degit` is no longer used and can be deleted.
    - `degit` is loaded only when a template is fetched, so the other commands do not wait for it.

- 7406c9f: **`expressots dev` reads `.env` in a v5 project**, as the starter's `npm run dev` does. On Node a new project stopped with `EXP4008`, because its tokens are in that file. A variable already set in the shell wins, a missing file is no error, and a `NODE_ENV` in the file is kept. A change of `.env` does not restart the application: press Enter. A v4 project loads its files itself, as before.

    `expressots prod` finds the build of a v5 project, `dist/main.js`; it looked for `dist/src/main.js`. It gives Node no `.env`: the platform sets the variables.

- 4781f7e: The CLI says what is wrong with a call, a folder or an install, and the line that corrects it.

    - It brings a TypeScript of its own (`^5.9.3`) and uses it where the project has none, or has TypeScript 7, which lacks the API that reads `expressots.config.ts`. `check`, `generate`, `build` and `openapi` ended with `Cannot read properties of undefined (reading 'fileExists')`. With TypeScript 7 in the project, `check` still finds the controllers that no module lists, and `upgrade` runs.
    - A misspelt option is named with the corrected call, and `generate` without a name says what to type.
    - Packages that are not installed, a missing `expressots.config.ts`, and `prod` without a build each name their fix.
    - `check` fails on a Node.js that is too old for the project, and names the lowest that works.

- f6820fb: **A coding agent needs one step less in the v5 starter.** `AGENTS.md` says what `npm test` covers; only `npm run dev` and `.env` are left out. The example shows how a test sends a header and where the tokens come from, and the reading command includes `jest.config.ts` and `.env.example`.
- 7537f78: `expressots studio --no-browser` starts Studio without opening a browser. Before, it ended with "Unknown command".
- a87296b: A new project asks for Node.js 22.15 or newer, which the OpenTelemetry packages of Studio need. On an older 22 the install printed 75 `EBADENGINE` warnings. The packages of ExpressoTS still run on every Node.js 22.
- a87296b: A project made with `expressots new --compat` starts without the warning EXP4021. Its `src/app.ts` says that no other website may read the answers, `security: { cors: { origin: [] } }`, and a comment shows how to allow one.
- 9bbc9ae: `expressots openapi` and the texts about `rateLimit()` say more exactly what they do:

    - In a v5 project `openapi` also stops when a route's path holds a secret from the environment, and the message shows the variable's name in its place. It knows more names: salts, seeds, signing names, `AUTH`, `BEARER` and names like `STRIPE_SK`. The README lists them.
    - `openapi` stops with the reason and the fix when `expressots.config.ts` does not load. It took such a project for v4 and installed Studio.
    - The README says that the document shows guards only, and that `x-guarded` does not say what a guard decides.
    - The warning of `rateLimit()`, the README and `llms.txt` say what to do where no client address is known: on Bun and Deno start the application with `serve()`, on Workers use the platform's own rate limiting.

- d340d5a: `inspect` and `check` say who can call a route as a request finds it. `inspect` prints the guards that run on it, also where it is marked `{ public: true }`, and `public` only where none does. The number of public routes in both, and `public` in `check --json`, counts the routes no guard runs on, marked or not. `inspect --json` is unchanged: `public` of a route there is the mark.

    `upgrade --help` names `--write`, the main help and `resources` say that `inspect` loads a v5 application, and the options and schematics that only v4 projects have are marked. `studio --help` says that `--src` has no effect.

- cf76b78: `expressots upgrade` keeps the body limit v4 had where `parse()` is called twice, or after `applyPreset()`: v4 keeps the first call's parsers, and `upgrade` wrote `maxBodySize` from the last one, so larger bodies would have got a 413. Where an `AppError` has v4's service argument or comes from a static as `AppError.notFound()`, it keeps `@expressots/compat` and names the line: the code did not compile after the last install. It takes `--without` more than once, no longer asks again to copy a class only the authenticator uses, and its fixes for string tokens, class-validator classes and tests that use `baseUrl` work as written. Where v4 signs callers in in more than one way, `upgrade` now names every route a further kind of caller gets into, also in modules written by hand, says to give each kind its role before you deploy, and names `limits.fileSize` and the status 201 for `@FileUpload()`. For a route that returns a `Buffer` it no longer says that the content type goes, which v5 keeps, but that the `Content-Length` does.
- 3e014b1: `expressots upgrade` knows that `@Interceptor({ priority })` always counts in a project on `@expressots/compat`, and keeps the order its interceptors run in.
- a87296b: `expressots upgrade` and `expressots check` say what is wrong in a project whose `@expressots/micro` is `npm:@expressots/compat@…`, as the CLI of 4.6 wrote it, and give the install command of the project's package manager: `npm install "@expressots/micro@^5.0.0"`. `check` answered `Class extends value undefined is not a constructor or null`; it is `EXP4022` now. The README of `@expressots/compat` names `@expressots/cli`, `@expressots/studio` and `@expressots/studio-agent` among the packages that go to `^5.0.0`.
- 4429bb1: `expressots upgrade`: the finding `agents-file` names both files that take the place of v4's `AGENTS.md`: the v5 template's `AGENTS.md` and `docs/agents.md`, which holds what only some changes need. `expressots new` writes both.
- a87296b: The report of `expressots upgrade` names what v5 does not have yet: `ETag`, and request bodies sent with `Content-Encoding`, which answer 400. Where v4 had CORS it also says that `OPTIONS` answers 200 with `Allow` in place of 204.
- 29c6a7d: `expressots upgrade` reports when the limit for JSON bodies or forms gets larger. v4 had one for each, v5 has one for both, `maxBodySize`, and the larger one is written there. It also names the cause where v4's CORS has a RegExp as `origin`, which `cors()` of v5 does not take, and prints the function to write in its place. It said before only that the rewritten code does not compile.
- e266977: `expressots upgrade` writes a test of v4 for core 5, so a project whose modules have all moved no longer keeps `@expressots/compat` for its tests alone. `setupExpressoTSMatchers()` goes where no test uses a matcher, and so do `autoCleanup: false` and `shutdown: true`. A test that uses more stays as it is, and the finding `v4-test` says what to write instead.

    - `empty-get` blocks a GET that can return `null` through a promise of a library's own class, as Prisma's `findUnique()`. It moved without a finding, and an unknown id got 200 with `null` where v4 answered 404.
    - A test that reads `container` or `port` of `createTestApp()` keeps `@expressots/compat`.
    - `guard-status` says which anonymous callers got 403 with 4.x and with `@expressots/compat` 5.
    - A rate limit no longer blocks where `express-rate-limit` is neither installed nor named in `package.json`: v4 limits nothing there, so nothing is lost. `express-middleware` says so as `changed`, with the `rateLimit()` to write for v5. `session()` and `headers: "lusca"` are treated alike. Where `package.json` names the package and it is not installed, it blocks and says why.
    - `express-middleware` says when `helmet` is not installed, since v4 sends none of its headers then.
    - `event-options` says that v5 has no `EventRecorder`, and `v4-test` what to do with a value a test makes itself, as a random secret.

- 42073cb: The links to the docs lead to the pages of ExpressoTS 5: `/docs/framework/…`, and `/docs/prologue/migrate-to-v5`, which `expressots upgrade` prints. The old addresses redirect.

    - **cli:** `expressots new` writes the folder `templates/starter`, which was `templates/v5-preview`. A project from `npx degit expressots/templates/v5-preview` needs the new name; a released CLI takes the templates of its own version and works as before. The starter's `docs/agents.md` says which bodies a schema checks, and how a route takes raw bytes.
    - **core:** `llms.txt` says the same.

- 340b14e: v5: more failures name their fix, and more mistakes stop the start.

    Refused at start, each with a code, `requestedBy`, `why` and `fix`:

    - Options `createModule()` and `serve()` do not have, and a `port`, `fallback`, application or options of the wrong kind. `toNodeHandler()` refuses `port`, `hostname`, `studio` and `shutdown`, and names `serve()`.
    - `guards`, `interceptors`, `middleware`, `body`, `params`, `query` or `headers` that is written but undefined: nearly always two files that import each other, and the text says so. The same for `inject()`, a module or an entry of a module.
    - `guards`, `interceptors` and `middleware` that are no list, entries without `check()` or `intercept()`, and a schema that is no Standard Schema.
    - A route that can never answer, because an earlier one with a parameter takes all its requests: list `/users/me` before `/users/:id` (EXP1009). For the same route twice: delete one or change its path. Only a route that nothing can reach is refused.
    - `@controller` and `@GET` without `()` or a path, `requireRoles()` without a role, a role `defineRoles()` does not have, `anyGuards()` of what is no guard, and `on()` or `@onEvent()` without an event or a handler.

    An error's own text is part of a 500 only when the environment is `development` or `test`.

    `serve({ shutdown: { timeout } })` with a wrong timeout throws EXP4006, no longer a `RangeError`. An instance as `authenticate` is EXP1007, no longer EXP1001. A misspelled option is answered with the list of options. An option that is refused, `maxBodySize` too, is told by its name and its kind.

    `expressots generate` puts a new v5 route in front of the one that would take its requests, `/users/me` before `/users/:id`. Where the modules come in the other order it writes nothing and names the change to `createApp()`.

    `expressots upgrade` blocks a route that v4 never reaches, because an earlier one takes all its requests (`shadowed-route`), and names both. It does not reorder routes.

- 035cb79: v5 is no longer called a preview.

    - **core, compat:** `FrameworkErrorCodeInfo` has no `preview` field any more, and no entry of `frameworkErrorCodes` carries it: every code is stable. Code that read `preview` can drop it.
    - **core:** `llms.txt` lists every error code a v5 project can meet, with what to do about it.
    - **cli:** `expressots check --help` says "v5 project". The v5 starter's `docs/agents.md` has the same list of codes, and the first command in its `AGENTS.md` also works in a project without the sample's `src/audit`.
    - **micro, adapter-express, studio-agent:** the README files and a type's comment name `@expressots/core`, not `@expressots/core/next`.

- b26f4e4: The texts that a developer or a coding agent works from say what the code does.

    - **core:** `llms.txt` says that `serve()` opens no port and rejects with EXP4003 when a provider's `bootstrap()` fails, and that only an exported handler answers 503. It has better fixes for EXP1003, EXP2005 and EXP3003, and no longer lists the codes of `@expressots/auth`, which is not on npm.
    - **cli:** a new project's `docs/agents.md` says the same, and explains events, middleware, values from a factory and `anyGuards()`. Its README says that you list an `@onEvent` handler in a module yourself. The help of `generate --priority` says what it orders: an event handler, or a v4 interceptor; lower runs first.

- 7d63793: **A v5 application whose `NODE_ENV` is not set now runs as production**, on Node, Bun and Deno too, as it already did on Cloudflare Workers and AWS Lambda. If you run v5 without `NODE_ENV`, you see general error texts, JSON log lines and no development warnings, and Studio does not start by itself. To get the details back while you develop, set `NODE_ENV=development`, for example in `.env`.

    - Only a written `development` or `test`, in `NODE_ENV` or in the `environment` option, shows details. An empty `NODE_ENV` counts as not set.
    - Test runners that do not set `NODE_ENV`, such as `node --test` and `deno test`, see production's texts too, unless the test uses `createTestApp()`.
    - `expressots dev` sets `development` for a v5 project when `NODE_ENV` is not set, and `expressots check` goes on naming unguarded routes.
    - v4 applications (`@expressots/compat`, `@expressots/adapter-express`) keep their rule: not set is development.

- Updated dependencies [3e014b1]
- Updated dependencies
- Updated dependencies [7bcb713]
    - @expressots/shared@5.0.0-rc.1

## 4.6.4

### Patch Changes

- 6fea6de: `expressots containerize` writes `Dockerfile.development.dockerignore` beside a new `Dockerfile.development`, for an application whose `bootstrap()` has `envFileConfig` with `files` that development does not read. With it the image of development has the env files that development reads, `.env`, `.env.local` and that of development, and not those that `files` names for other environments. A command that runs in that container with another `NODE_ENV`, such as tests that read `.env.test`, no longer finds its file there: give it the variables in the compose file, or remove the line. `.dockerignore` and the other images are as before.

    Files that exist stay as they are, so a project that has a `Dockerfile.development` gets the new file with `--force`, which writes the others again too. BuildKit reads the new file in place of `.dockerignore` and it has a copy of that file: a line that you add to one belongs in both.

- Release v4.6.4
- Updated dependencies
    - @expressots/shared@4.6.4

## 4.6.3

### Patch Changes

- Release v4.6.3
- Updated dependencies
    - @expressots/shared@4.6.3

## 4.6.2

### Patch Changes

- e67c224: `containerize`, `cicd` and `migrate` write the values of a project's own files so that the generated file can be read:

    - The production image copies the `outDir` of the project's tsconfig, not always `dist`. The name may have spaces and letters of any language, as may env files and workspace folders.
    - A value that cannot be written stops the command before the first file: it names the value, the file that has it and what to change. This is for `outDir`, `sourceRoot`, `entryPoint`, workspace folders and the version of pnpm. An env file with such a name is left out, with a warning.
    - The image name in `Jenkinsfile`, `azure-pipelines.yml` and the `docker:build` script is always one that Docker takes.

- e67c224: The `.dockerignore` of `containerize` lists `.studio/`, so what Studio records on a machine stays out of an image.
- e67c224: The Deployment that `containerize kubernetes` writes has a `securityContext` with every preset, not with `secure` alone: the app runs as the user of the generated image, by its number, without capabilities, without a way to gain rights, and with the seccomp profile `RuntimeDefault`. The image of `dev` runs as root, so its Deployment names no user. `migrate` from Docker Compose to Kubernetes does the same. Where the Dockerfile is not from the CLI, a comment says what to add.
- 7385478: `expressots upgrade` says where guards and interceptors run in another order in v5, and writes files that have several statements on one line.

    - `unknown-code` blocks a route with two or more guards where the code does not tell the `priority` of one: its class or a base class sets it in code, has a decorator on the field, or gives `this` to other code while it is made, as in `Object.assign(this, options)`. `upgrade` took v4's default, so the guards could be written in the wrong order.
    - `guard-status` names a guard of a route, `@RequireRoles()` and `@RequireAuthentication()` too, that v4 ran before a guard of the controller. v5 runs the controller's first: the same callers get in, but each guard runs for other callers than before. The fix keeps v4's order without leaving a route open.
    - `express-interceptor` (`changed`) names the routes that have guards and interceptors. v4 ran the interceptors first, so they saw the callers a guard refuses; in v5 they do not. A middleware does.
    - Several imports, or a whole class, on one line are upgraded. That stopped with "Cannot find name" or "two edits overlap". Where two changes still meet, `unknown-code` names the file and says to run the formatter on it; the other modules move.

- ecacef0: `expressots upgrade` carries `this.setTrustProxy()` over to `trustProxy` of `serve()`, so v5 sees the same client address behind a proxy. It stopped at the call with `app-hook`.

    - It moves where the value is certain: the only `setTrustProxy` in the project, a plain statement directly in `globalConfiguration()` or `configureServices()`, with a value that is fixed in the source: a number, `false`, a list of strings in place, or a `const` that is such a number or `false`.
    - Everything else is one `trust-proxy` finding, listed first: several calls, a call behind a condition or in a helper, and every value read at run time, such as from `process.env`. It names every use and says what to write. It suggests no value.
    - While a module stays on v4, `App` keeps its call and `serve()` gets the option as well. If `serve()` already has another value than the call, `trust-proxy` blocks. If `App` has no call, a `trustProxy` you gave `serve()` stays as it is, without a finding, and counts for the modules that move.
    - Express's own `app.set("trust proxy", …)` is `trust-proxy` too, and is not converted: it reads some `X-Forwarded-For` headers differently. The advice to move it to `bootstrap()` of a provider was wrong, since a provider has no Express application.

- b061ee7: The pipelines and images of `expressots cicd` and `expressots containerize` run through for a project with Yarn, and CircleCI reaches the Kubernetes cluster that it deploys to.

    - **Yarn 2 and later:** on every platform, each job enables Corepack before it calls Yarn, and installs Corepack first on Node 25 and later. The install stopped, as the images have Yarn 1. A project with `yarnPath` in `.yarnrc.yml` runs that Yarn, without Corepack. The install is `yarn install --immutable`.
    - **Which Yarn:** the version in `packageManager` decides, and not only whether there is a `.yarnrc.yml`.
    - **Audit** of `containerize`'s pipelines: `yarn npm audit --all --recursive --severity` for Yarn 2 and later, which stopped at `--audit-level`, and `yarn audit --level` for Yarn 1, which ignored it.
    - **Audit with Yarn 2 and later**, in both commands: covers the dependencies of dependencies and every workspace. `cicd` checked only the direct ones of the root, and passed for a weakness below them.
    - **Image** with Yarn 2 and later: it builds without a `.yarn` folder in the repository, and on Node 25.
    - **CircleCI and Kubernetes:** the deployment takes the kubeconfig, in base64, from `KUBE_CONFIG`, an environment variable of the project. It had no access to a cluster. Without the variable the job stops and names it.

    Files that were generated earlier stay as they are until the command runs again with `--force`.

- f973dcf: A new project installs, builds and tests with Yarn 4, with one copy of `@expressots/core`.

    - **One copy of core with Yarn 4.** A new application had two versions of `express`: the starter named 5.2.1, and `@expressots/adapter-express` got 5.3.0 from its range `^5.1.0`. `express` is a peer of `@expressots/core`, so Yarn 4 installed a copy of core for each, and the build stopped with "Types have separate declarations of a private property 'container'" (TS2322 in `src/app.ts`). The starters now name the adapter's range.
    - **An existing application with Yarn 4 and this error:** keep all `@expressots/*` packages on one version, write `"express": "^5.1.0"` in `package.json`, and run `yarn install`.
    - **`expressots new` with Yarn 2 or later** installs the project. It stopped at the option `--ignore-engines`, which only Yarn 1 has. It also writes `nodeLinker: node-modules` to `.yarnrc.yml`, unless the project has that file: with Yarn's Plug'n'Play, the tests of a new project do not run on Node 20 and 22.
    - **When Yarn refuses a version that is younger than its `npmMinimalAgeGate`,** `expressots new` says what to do: wait until it is old enough, or list each package that Yarn names under `npmPreapprovedPackages` in `.yarnrc.yml`.

- Release v4.6.2
- Updated dependencies
- Updated dependencies [e67c224]
    - @expressots/shared@4.6.2

## 4.6.1

### Patch Changes

- 84f0d34: `expressots check`, `inspect` and `upgrade` tell the truth about a project that is on v4 and v5, and about one they cannot read.

    - `check` covers both halves in one run, also with `--json`: `ok` is both, `v4` has the outcome of v4's half, and `error.half` says where a failure is. It exits with 1 if either fails. Before, it checked v5's half alone and passed when v4's was broken.
    - `check` of a v4 project uses the `tsx` of the project, so a globally installed `expressots` works where `PATH` has none.
    - `inspect` lists the routes still on v4 too, in the JSON as `v4.routes`, and names the v5 route that answers instead where there is one (`answeredBy`).
    - `upgrade` no longer says "Every module is on v5 already" when it found no module: it says where it looked. For `expressots.config.ts`, `package.json` and `tsconfig.json` that do not parse it names the line. It exits with 2.
    - A check run of `@expressots/core` reports the routes the application registered, as `served`, when `EXPRESSOTS_CHECK_ROUTES` is `1`: `inspect` sets it.

- 9fe08c3: `test:coverage` works in a new Cloudflare project. The script stopped with "Cannot find dependency '@vitest/coverage-v8'", because the project did not declare a coverage package. It now declares `@vitest/coverage-istanbul`, in the version of its `vitest`, and `vitest.config.mts` selects it and reports every file in `src/`. V8 coverage does not work inside workerd: it stops with `No such module "node:inspector/promises"`.

    In a project you already have, install `@vitest/coverage-istanbul` as a development dependency, in the version of `vitest`, and add this to the object in `vitest.config.mts`:

    ```ts
    test: {
        coverage: { provider: "istanbul", include: ["src/**/*.ts"] },
    },
    ```

- 6a92115: The Compose file of `expressots containerize` asks for the database password, and in production and staging only the application reaches the database and Redis.

    - Set `POSTGRES_PASSWORD` in the shell or in `.env`: `docker compose up` stops without it. `DATABASE_URL` is made from it, so use letters and digits only, as `openssl rand -hex 24` prints.
    - Development starts with nothing set. The ports of the database, Redis and the debugger are on `127.0.0.1`, for tools on the same machine.
    - The Kubernetes secrets of `expressots migrate` have empty values to fill in.

    A file that was generated earlier stays as it is until the command runs again with `--force`; without it, `containerize` names the lines to change. PostgreSQL keeps the password that its volume was first started with, so after `--force` give it the new one, or the application cannot connect:

    ```bash
    docker compose up -d db
    docker compose exec db psql -U postgres -c "ALTER USER postgres PASSWORD 'the new one'"
    ```

- 6a92115: The Compose file of `expressots containerize` lists the variables that the application needs, as `ADMIN_TOKEN: ${ADMIN_TOKEN:?set ADMIN_TOKEN}`, so `docker compose up` names the missing one and stops. A v5 preview project got none of them, and its container restarted without end.

    - The names come from the schema of `defineEnv()` in a v5 preview project, and from `envFileConfig.required` of `bootstrap()` in a v4 one. The source is read and never run. A field with a default, or an optional one, is left out.
    - No value of a `.env` file and no default is written. A variable that the file's own `env_file` or database service has is not asked for again.
    - What the source does not say, such as a schema that a function makes, is left out, and the command names it.
    - The names are no longer read from comments, and `DATABASE_URL` is also asked for when the project has no database service.

    A Compose file that was generated earlier stays as it is until the command runs again with `--force`.

- 9444699: The files of `expressots containerize` work together, and its presets do what their names say.

    - With `staging`, the Compose file and the pipelines build `Dockerfile.staging`, the one that is written. They named `Dockerfile`, which was not there.
    - The presets `minimal`, `secure`, `fast-startup` and `multi-arch` wrote the standard Dockerfile. Now `minimal` leaves out npm, type declarations and source maps; `secure` has no npm and files the app cannot change, and Compose and Kubernetes give it a read-only filesystem without capabilities; `fast-startup` has the dependencies compiled in the image, with Node 22 or later; `multi-arch` builds for ARM64 and x86_64 with `docker buildx`, and in the GitHub pipeline.
    - `--include-security-scans=false` leaves the scans out of every pipeline. On GitHub it had no effect with the default strategy. `--ci-strategy basic` has none either, as with `cicd`.

- 9444699: The `docker-setup.js` of a project with local packages (`file:`) works in an ES module project, and with a package that is a folder. It failed in both.

    - A folder is packed with `npm pack`, with its built files also where git ignores them, and without `node_modules` and `.env` files.
    - `expressots dev -c -b` runs it before every build, so a changed local package is in the image. It ran only once.
    - `docker-compose.development.yml` no longer has a volume for `/app/node_modules`. Compose kept it for the new container, so a rebuild still ran the old packages. A project that has the line keeps it: remove `- /app/node_modules` from it.
    - The Dockerfile copies all of `.docker-deps`, so it stays right when a package gets another version.

    A project that has the script already keeps it: delete `docker-setup.js` and the Dockerfile, then run `expressots containerize` to get the new ones.

- 078ed6c: The end-to-end jobs of `expressots cicd` and `expressots containerize --include-ci` run in the projects that they are written for. They ran the scripts `start` and `test:e2e`, which no project of `expressots new` has.

    - A project without a `test:e2e` script gets no such job, and the command says how to get it.
    - The application starts as `expressots migrate` starts it: with the `start` script, or `node` and the compiled entry point.
    - The job asks the health route until the application answers, for a minute at most, instead of waiting ten seconds. What the application wrote is shown at the end.
    - The variables that the application requires come from the secrets of the platform. The job names one that has no value, and the command lists them.
    - GitLab's PostgreSQL has the password that it does not start without, and is there only when the project uses PostgreSQL.
    - The GitHub pipeline of `containerize` tests the image that it just pushed. It ran a Compose file that nothing wrote, and passed when the tests failed.

    The test jobs fit the v5 starter, whose `npm test` runs `expressots check` first. The check needs the variables that the application requires, so the jobs stopped with EXP4008.

    - When the `test` script runs `expressots check`, the step that runs the tests takes those variables from the secrets of the platform, and names one that has no value. The pipelines of other projects stay as they are.
    - Both commands list the variables. Make values for tests, not those of production: a test job runs the code of every branch.
    - A pull request from a fork gets no secrets, so its test job fails; the message says why.

    `expressots llms` says for a v5 project that `npm test` checks the wiring first. The README of `expressots new --target cloudflare` says that a string is answered as text, not as HTML.

    CircleCI's jobs ask for the `default` version of Docker, in place of 20.10.24, which CircleCI has deprecated.

    The `railway.json` that `expressots migrate` makes from a Compose file names no start command: the image starts itself, and the `minimal` and `secure` images have no npm.

    Files that were generated earlier stay as they are until the command runs again with `--force`.

- 78165bd: `expressots g interceptor` writes an interceptor that logs method, path and time when the answer is sent, on routes with and without a guard. The opinionated one logs the status too. Its comment says that the route sends its own answer and that exception filters handle its errors. Interceptors you already have are not touched.
- f5f1076: The health checks that `expressots containerize`, `migrate` and `profile optimize` write ask for the project's own health route. They asked for `/health`, and an application with a global prefix, as a new v4 or v5 preview project has, answers at `/api/health`: its container was marked unhealthy, or got no traffic.

    - The route and the prefix are read from the source of v4, micro and v5 preview projects. Nothing of the project runs.
    - When there is no health route, when it has guards, or when its prefix is worked out at run time, no path is asked: the check only sees whether the port is open. The command says so, and why.
    - The image starts the `entryPoint` and `sourceRoot` of `expressots.config.ts`. The image of a micro project looked for `main.js` and stopped at once.

    A file that exists is kept. To get the new check, run the command again with `--force`, or change the path by hand.

- f5f1076: `expressots container-dev start -c` runs the `docker-setup.js` of a project with local packages as `dev -c` does: before the first build and with every `-b`. It never did, so its image had an old copy of them, or none.

    - Both also run it when an image is missing, as after `docker image rm`. Compose builds then, with or without `-b`.
    - `docker-setup.js` no longer packs what git ignores in a package's folder, such as logs and local keys. Built files stay when `main`, `exports`, `bin` or `types` of its `package.json` name one of them, and so does all that `files` lists. The script names what it left out.
    - `expressots dev` finds `tsx` in the `node_modules` of the project or of its workspace. A globally installed CLI failed with `spawn tsx ENOENT`. When `tsx` is missing, the message has the command that installs it.

    A project that has a `docker-setup.js` keeps it: delete it and run `expressots containerize` to get the new one.

- 6a92115: The Railway and Render files of `expressots migrate` start the application with a command that the project has. They named `npm run start`, and no project of `expressots new` has a `start` script.

    - The `web` process of a `Procfile` wins when the project moves from Heroku, then a `start` script of `package.json`. Without either, the command is `node` with the compiled entry point, which the `Dockerfile` starts too: `node dist/src/main.js` in a v4 project, `node dist/main.js` in a v5 preview one.
    - The build command of `render.yaml` installs the development dependencies too. Render builds with `NODE_ENV=production`, where npm and Yarn 1 left out the compiler. Without a lockfile it is `npm install`, as `npm ci` fails there.
    - The entry point is also right, in the `Dockerfile` too, when `outDir` or `rootDir` is in a tsconfig that `tsconfig.build.json` extends.

    Files that were generated earlier stay as they are until the command runs again with `--force`.

- 4f8a4b5: The images and pipelines of `expressots containerize` and `expressots cicd` use Node 24, and every platform scans the image that it pushed and deploys that same image.

    - **Node version:** 24, also for `engines.node` such as `>=20.19.0`. A project that rules 24 out, with `20.x` or `>=20 <23`, keeps its own. `cicd --node-version` still wins.
    - **Image:** no preset for production has npm, Yarn or Corepack in the final image, as the app starts with `node`. `docker run <image> npm run …` no longer works.
    - **Scan** (GitLab, CircleCI, Jenkins, Bitbucket, and Azure with `containerize`, as on GitHub): the pipeline lists high and critical weaknesses of the pushed image, and stops before a deployment for a critical one that a newer version fixes. The npm of the base image is no longer left out.
    - **Deployment:** Kubernetes and Cloud Run get the image that the run pushed. Railway, Fly.io, Render and Amazon ECS build or choose their own, and a comment in the file says so.
    - **pnpm:** every platform installs it before its first use, and the image has the same one: the version that `packageManager` names, or one that reads the lockfile. The image took the latest, which stops for a dependency with a build script that nobody approved.
    - **Node 25 and later:** the image installs pnpm with npm, as these versions have no Corepack. Yarn comes the same way, which Node 26 does not have.
    - **Audit:** the job of GitLab's `security-focused` installs pnpm or bun first. It failed with `pnpm: not found`, and the pipeline went on. Yarn Classic runs `yarn audit`, as it knows no `yarn npm audit`.
    - GitLab with the strategy `basic` has no stage without a job.
    - A line of `.gitignore` that is no valid pattern, such as `foo[`, no longer stops `cicd` and `containerize`.

    Files that were generated earlier stay as they are until the command runs again with `--force`. New ones use Node 24.

- 6a92115: The GitLab, CircleCI and Bitbucket pipelines of `expressots cicd` and `containerize --include-ci` name the images of others by a version and its digest. Trivy and kubectl ran whatever `latest` was that day.

    - kubectl runs in `alpine/kubectl:1.37.4`, for clusters of 1.36 to 1.38. `bitnami/kubectl` is published as `latest` alone now.
    - Trivy runs in `aquasec/trivy:0.77.0`. The Bitbucket pipe `aquasecurity/trivy-pipe` is no longer published, so that step runs the image. The GitLab job of `containerize` starts it with a shell, without which it failed.
    - CircleCI gets a tag that its image has: `cimg/node:20` was never published, and is `cimg/node:20.20` now.
    - The Railway job for GitLab uses the project's Node version, no longer Node 20. `docker:latest` and `alpine:latest` are `docker:29` and `alpine:3`.

    A pipeline that was generated earlier stays as it is until the command runs again with `--force`.

- 17bc536: The pipelines of `expressots cicd` and `expressots containerize --include-ci` run the scripts that the project has, and a step that fails is seen.

    - **Lint:** the job is written only when there is a `lint` script. A v5 project has none, so its pipeline stopped before the tests. The command says how to get the job.
    - **Format** (`containerize`, GitHub): the step runs the project's script that checks the format, or `prettier --check` when Prettier is installed. It could not fail, and is left out when the project has neither.
    - **Coverage:** the step runs `coverage`, `test:coverage` or `test:cov`, else the `test` script with `--coverage` when that ends in Jest or Vitest. It fails when the tests do, gets the variables that the tests need, and does not run the same tests twice. With pnpm it found no tests.
    - **Image scan** (GitHub, and Azure with `cicd`): it reads the image that the run pushed, no longer `latest`, before a deployment. A critical weakness that a newer version fixes stops the pipeline; the npm of the base image, which the application does not run, is only listed, as are high ones.
    - Dependency audits, scans and uploads of reports still do not stop the pipeline, and a comment in the file says so.
    - Both commands say when there is no lockfile, or when `.gitignore` lists it.
    - `containerize` says that the end-to-end job does not run for a pull request.

    Files that were generated earlier stay as they are until the command runs again with `--force`.

- 9444699: `expressots cicd init|generate` and `expressots migrate init|generate` keep the files that exist, as `containerize` does. Until now they replaced them: a `.github/workflows/ci.yml`, a `Jenkinsfile` or an edited `migrate.js` was lost.

    - `--force` writes them again. The output lists what was created, replaced and kept.
    - `migrate` says when a checklist or a `migrate.js` of an earlier migration was kept beside the files of another one. It exits with 1 when it cannot write.
    - `containerize`, `cicd` and `migrate` no longer ask GitHub for templates. The address answered 404, so the built-in ones were used every time, after a wait. What a version writes now depends on that version alone.

- f5f1076: The GitHub pipelines of `expressots cicd` and `containerize --include-ci` name each action by the commit of a released version, with the version beside it. Trivy, Snyk, flyctl and Dependency-Check ran whatever was on their main branch that day, with the secrets of the project. GitHub's own `actions/*` stay at a major version.

    - `expressots cicd validate` finds the file that `containerize --include-ci` writes for GitHub, `cd-docker.yml`, and looks in `--output-dir` when it is given.

    A pipeline that exists is kept: run the command again with `--force` to get the pinned one.

- f5f1076: `expressots profile image` says that an image was not scanned when `trivy` is not installed or fails, and how to install it. It said "No vulnerabilities found".

    - `--format json`, and `--output`, work for `profile image`. Its `scan` has either the `vulnerabilities`, or `scanned: false` and the reason.
    - `profile container` and `report` say that their score is of the Dockerfile, and that no image was scanned. `report --format json` prints nothing but the JSON.

- 9444699: `--include-security=false` and `--include-size=false` of `expressots profile` have an effect. Nothing read them. They leave those findings out, and out of the score; for an image, the `trivy` scan and the size.

    No option is removed. The help names the actions that read `--severity`, `--format`, `--output` and the target, which is an image name: the path of a Dockerfile goes to `--dockerfile`.

- 1cf413e: The README says that `expressots check` always lists the warnings `EXP4010` to `EXP4013`, also with `NODE_ENV=production` or `EXPRESSOTS_DEV_WARNINGS=off`.
- 06fdff6: `expressots upgrade` stops at a v4 interceptor that would answer differently in v5, and names two more differences.

    - v5 gives an interceptor the handler's errors, which v4 never did. A `catch` around `next.handle()` that does not throw the same error again on every path, or calls `next.handle()` again, is now blocked with `express-interceptor`; it was only `changed`. One that ends in `throw error` stays `changed`. Also blocked: a second `next.handle()`, a `throw` after it, a `finally` block that is left with `return` or `throw`, and a change to the value it gives.
    - The priority in `@Interceptor({ priority })` counts only where v4 counts it, which is where the project calls `setupInterceptorsForExpress()`. A `priority` field of the class always counts. Where the code does not say whether the call runs, and the order depends on it, the finding gives both orders.
    - `auth-provider` says that `authenticate()` returns `undefined` for every caller whom v4's `isAuthenticated()` answered no for, with and without an `Authenticator` in the project.

    `expressots check` names `getRequestListener()` where `main.ts` calls it only under a condition that the check run does not meet. It asked for `bootstrap()` or `listen()`.

- 025e6e2: `expressots upgrade` rewrites `isAuthenticated()` in a v4 guard. It stopped at each one with `no-v5-form`.

    - `await context.principal.isAuthenticated()` becomes `context.principal !== undefined`, and a negated one `=== undefined`. A destructured `principal` and a call returned without `await` are read too.
    - The guard stays blocked, with what to do, where v5 could let in another caller: v4's method asks more than whether there is a caller, `upgrade` does not find or cannot read it, its answer is not awaited, or the guard reads the principal before it asked.
    - A handler or a service that asks it is treated as before.

- 62f85f5: - With `opinionated: false`, `expressots g s user/create post` and `g c` write the route of the method: `@Post("/")` with a small `execute()`. The method was ignored and the class was empty. Without a method the class is empty, as before. Since the new controller answers one method, `g s user/create post` and `g s bill/create get` share `/create`.
    - `expressots new` names the project before it installs. An install that failed left the template's name in `package.json`, and one that succeeded left it in `package-lock.json` and `bun.lock`.
- 08828c8: `expressots generate` gives a file its own name, and no two controllers the same request:

    - With `opinionated: false`, a name that has its schematic's name in it is kept. `g p provider-x` wrote `providers-x.provider.ts` with the starter's `scaffoldSchematics`; it now writes `provider-x.providers.ts`, as `g p x` writes `x.providers.ts`. Entities, guards and interceptors had the same fault.
    - In the opinionated layout, `g s user/list get` and then `g s user/find get` both got `GET /user`, and nothing said so. The first keeps it. The second gets its own name behind the folders, `GET /user/find`, and the command says so. `POST /user` and `GET /user` still share the route.
    - A v4 route is taken only when another controller answers the same method on the same path, also with `opinionated: false`, where the method did not matter. `@All` takes every method. A controller whose routes cannot be read (a computed path, a decorator the CLI does not know, `@Version`), or that has none yet, takes its whole prefix, as before.
    - In a v5 project, a route that the project answers already is refused before anything is written, with a command that works: the application did not start with both (`EXP1009`). In the v5 starter, `g s users` was one.
    - When a name is taken, the suggested folders are now `app`, `admin` and then `api`, which is the starters' route prefix.

- 9d947b4: - `expressots g guard` writes a guard for `@UseGuards()` that refuses every request until you write its check: `implements IGuard`, with `canActivate(context: GuardContext)`. In a v5 project `check()` does the same.
    - `expressots new ./api` and `new apps/api` name the package `api`, so Yarn 1 installs it. What npm refuses in a name is replaced: `My App` keeps its folder and is the package `my-app`. A scope stays, as in `@acme/api`. When no name can be made, nothing is created and the message names the fix.
    - The name typed at the prompt of `expressots new` is the one in `package.json`, with `--directory` too.
- 5b17744: `expressots openapi --fail-on-drift` in a v5 project tells when an authenticator changes to a scheme that is not registered at IANA, such as `Cookie`: `GET /users: security changed`. The committed document still named the old scheme, and the check passed. A scheme added by hand is still ignored, unless it is to the letter what the command writes (`bearerAuth`, `{ "type": "http", "scheme": "bearer" }`): give yours a name of its own.
- 537f76f: `expressots openapi` in a v5 project lists 413 on every route that can answer it: a POST, PUT, PATCH or DELETE, and a GET with a `body` schema. The body limit is 1 MiB where nobody sets one, but 413 was listed only where the route had its own `maxBodySize`, and there also on a GET that reads no body.

    `--fail-on-drift` reports this difference once for an existing v5 project (`POST /users: responses changed`). Run `expressots openapi` again and commit the document.

- f921982: `expressots openapi` in a v5 project writes how callers sign in, and lists 400 and 413 where they are answered. The limit and the scheme need `@expressots/core` of the same release; with an older one they are left as they were.

    - Guarded routes have `security`, and the document one entry in `components.securitySchemes`: the scheme a 401 names, so the authenticator's `scheme`, or `bearer`. A scheme that is not registered at IANA, such as `Cookie`, is not written, and `x-guarded` marks the route as before.
    - A POST, PUT, PATCH or DELETE without a `body` schema lists 400: it answers that to malformed JSON.
    - With `createApp(..., { maxBodySize: 0 })`, a route that sets no limit of its own no longer lists 413.

    `--fail-on-drift` reports these differences once for an existing v5 project (`POST /users: responses, security changed`). Run `expressots openapi` again and commit the document. A scheme you added by hand is still ignored by the check, but writing the document again replaces the file: add it again.

- Release v4.6.1
- bce91b0: `expressots upgrade` names the routes behind a middleware whose path repeats the global prefix, such as `/api/admin` with the prefix `/api`. It said that no route was behind it.
- Updated dependencies
    - @expressots/shared@4.6.1

## 4.6.0

### Minor Changes

- 0c2f48e: `expressots new <name> --preview -p <package manager>` scaffolds the v5 preview: an application on the v5 API from `@expressots/core/next`, with guards, events, Studio and an `AGENTS.md`. The interactive prompt offers it as "Application (v5 preview)". `--preview` cannot be combined with `-t`, `--target`, `--preset` or `--events`; each combination is refused with its reason before anything is written.

    In a project whose `expressots.config.ts` has `preview: "v5"` (new in `ExpressoConfig`), `expressots generate` keeps v4's commands, aliases and path forms and writes v5 code: `@controller` and `@GET`…`@DELETE` with schemas in the route's options, `@provideSingleton()` use cases and providers, `inject()` fields, zod DTOs, `createModule([...])`, `@onEvent` handlers and `Guard` objects. `g service` writes a route in a feature folder under `src/`, lists the controller in the feature's module, and adds a new module to `createApp([...])`. The route ends with the resource's name, so `billing/invoice` and `billing/payment` do not share a route. The CLI edits `app.ts` and module files only when it can read them, and prints the lines to add otherwise, or when another module of the same name is already listed. `g middleware` and `g config` are refused in a v5 project, with what to use instead. Projects without `preview` get v4 output, unchanged.

- 1a0bdc2: `expressots new --preview` writes the project's `.env` with a random `ADMIN_TOKEN` and `MEMBER_TOKEN`. The v5 preview template no longer accepts built-in tokens: it refuses to start until both are set to at least 32 bytes.
- cdbe794: `expressots upgrade` names more of what would let a caller in that v4 refused:

    - `auth-provider` quotes an `isAuthenticated()` that asks more than who the caller is, with the routes it decides about: v5 lets in every caller the `Authenticator` returns. The fix for a suspended caller is to return `undefined`, not a caller with no roles.
    - A controller that extends a class with v4 decorators is told which guards and interceptors v4 applies from there, on which routes, and to write them on the controller itself. "Inject it instead of extending it" alone took the guards away. A base class `upgrade` cannot follow (`extends Guarded(Base)`), or one of another package, blocks and says what to look for.
    - A v4 name in a helper file blocks the modules whose classes use it or are given to it, as `lock(MyController)`. So does a guard that returns `any`: v5 lets in for `true` alone, v4 also for `1` or a `GuardResult` that allows.
    - A fix that says to refuse a request names the route's own `middleware` first, and says that v5 matches paths in any case.
    - `env-order` is new: it names each line that reads `process.env` while its file is loaded, with the routes whose guards use it. v4 ran those lines before `loadEnvSync()`, v5 runs them after. `process["env"]` and `node:process` under another name count too.
    - `auth-provider` names a `getUser()` that throws or answers itself, with the open routes: v4 refused that caller there too, and v5 does not ask the `Authenticator` on a route with `public: true`.
    - Middleware of the project that can end a request without passing it on counts as one that may keep callers out: no route behind it is written `public: true`. It may answer with whatever status, also where it calls `next()` as well, call code of the project that throws, or be code `upgrade` cannot read. That holds back ordinary ones too, such as a health answer, a redirect to HTTPS, or CORS written by hand. One that always calls `next()` and sends nothing, as a logger, stays as it was.
    - The `express-response` fix writes out the options a cookie has, also where it is cleared, with `maxAge` in seconds. It keeps the status and the type of v4: `Response.json(value, { status: 201, … })` where a `@Post` returns an object, `text/html` for a string, and 204 with no body where v4 dropped it.

- de772a5: `expressots upgrade` names or blocks what would let a caller in that v4 refused:

    - `shadowed-route` also compares the routes that move with each other, across modules and within one. v4 asks the controller imported last, v5 the one listed first; where another route would answer, the finding names both and the order of the list that keeps v4's answer. Two controllers with the same route block in the dry run too, not only in `--write` with EXP1009.
    - A decorator of the project on a route, its controller, or the method of a guard or an interceptor blocks (`unknown-code`): v5 calls those with other arguments, so a check in it would never match.
    - `auth-provider` quotes an `isInRole()` that asks more than the list of roles, with the routes it decides about, and names `permissionHierarchy`.
    - Middleware whose code answers 401 or 403 counts as authentication, whatever its name. `middleware-dropped` lists every route that loses a middleware of a path, and says when one `Authenticator` stands for several ways to sign in.
    - Accepting the loss of such middleware with `--without` no longer opens its routes: without an `Authenticator` their module stays on v4 and the exit status is 1.
    - Middleware added behind an `if`, in a loop or by a helper is `express-middleware`, not `app-hook`.

    It also always ends, where it could repeat for ever once the last module was moved by hand and something did not compile. `--write` then takes v4's empty class away. A source with a syntax error is named, with exit status 2, instead of "Every module is on v5 already", and so is a name `--without` does not know.

- 6367009: `expressots upgrade` keeps the empty answer of a route marked `@Http(204)`: the v5 route says `status: 204`, whatever the handler returns or declares, so data v4 kept back is not sent. It answered 200 with the value before, under `status-default`.

    Where a project loses a rate limit or request logging, `express-middleware` and `middleware-dropped` name what v5 has for it: `rateLimit()` of `@expressots/micro/node`, for single routes such as sign-in, and `requestLog()` of `@expressots/micro/middleware`. Upgrade writes neither, and a rate limit still blocks until `--without` accepts its loss. For one on a single route, the finding says how to keep it until the v5 route has `middleware: [rateLimit()]`. With `--without helmet` or `cors`, the report names `secureHeaders()` and `cors()`, and `Middleware.add(cors())` no longer stops `upgrade` with an error.

    The report ends with the address of the page that explains each rule, and `--json` has it once as `docs`. Neither is there without findings.

- e1f0ff7: Every fix `expressots upgrade` gives works when it is followed word for word, and the report is shorter:

    - A module that waits for a blocked one no longer has findings of its own in the text: the cause is printed once, with the modules that wait. `--json` still has every finding, and `waitsFor` names the module that is waited for. Findings that say the same of several files are printed as one.
    - `shared-class` with v4's authenticator says to give that a copy of the class, so that a module kept on v4 for `@FileUpload` no longer holds the others back. `@FileUpload` also says how v5 takes an upload.
    - `express-response` writes out the `new Response()` that keeps a content type, a file name, a cookie or a redirect. `empty-get` is not reported where the handler answers through `@response()`.
    - `string-token` says what replaces a token v4 binds itself, such as `"IPermissionService"`. Exception filters and an error handler of `setErrorHandler()` point to `AppError`, not to a proxy.
    - `v4-test` says where to set the variables a test passes as `env`, now that `app.ts` builds the v5 application on import: in the setup file the Jest config names, or in a new one. The README shows a test of both halves.
    - An `@expressots/micro` older than `@expressots/core` is named with the version to install, and a `type-error` that is no module's says which code to change.
    - After the last step, `app.ts` keeps nothing only the v4 class used. `package.json` and `tsconfig.json` are cleaned also where `overrides` names the adapter, and `notes` says what stays and why. With core from a tarball, `@expressots/micro` gets its own.

- 7ffc33b: `expressots upgrade --write` moves a project module by module. The modules that are ready go to `createApp()`; the others stay on v4, and the report says why. `src/app.ts` then exports both halves, and `src/main.ts` serves them on one port with `serve(app, { port, fallback })`, which stops both. Run it again as more become ready: they join the same `createApp()`, and the last run takes the v4 half away. `expressots check` must pass for both halves, or every file goes back.

    What would change an answer blocks: a route of a module on v5 that shares requests with one still on v4, in either direction (`shadowed-route`); a class that v4's authenticator needs too (`shared-class`); a `createApp()` with another prefix than v4's, or without what replaces v4's `helmet` and CORS. `mixed-state` says what a project on both versions has to know.

    A PUT, PATCH or DELETE route with no `@Http()` keeps v4's empty 204: upgrade writes `status: 204` where v4 dropped a value, and the report names those routes. The rule `status-default` is gone.

    Express middleware that looks like authentication, by its name or package, now blocks with a plain warning: the routes that move would be open to anyone, and the fix is an `Authenticator` with `requireAuth()` in `createApp()`. Upgrade no longer writes `public: true` on the routes such a middleware covered. If `--without` accepts the loss, `middleware-dropped` names those routes, also after `--write`.

    In a project on both versions, `expressots check` and `expressots inspect` say that the routes still on v4 are not covered, as `notCovered` with `--json`. `expressots openapi` says it on stderr, when it writes and when `--fail-on-drift` passes or fails; the document and the exit status are as before.

    `llms.txt` of `@expressots/core` describes it.

- 20327e7: `expressots upgrade` reports what stands between a v4 project and the v5 API (`@expressots/core/next`), module by module. A module is ready, or blocked by findings that each name a rule, a place and a fix; most fixes are valid v4. `--without <names>` accepts losing application-wide middleware v5 does not have, `--json` prints one object, and the exit status is 0 (nothing left by hand), 1 (something is blocked) or 2 (it could not run). Without `--write` it changes no file, and it runs none of the project's code to read it. It uses the project's own TypeScript, loaded only when the command runs.

    `llms.txt` of `@expressots/core` names the command.

- 79656ac: `expressots upgrade` shows what each ready module becomes on the v5 API, as a diff per file and as `changes` in `--json`: injection, providers, modules, events and life cycle. The whole project is type-checked in memory with the changes, and a module whose rewrite brings an error is blocked with `type-error`, the v4 line and TypeScript's message.

    `@provide()` becomes `@provideSingleton()` only where no caller can tell. A class that computes a field's first value (`Date.now()`), sets a field through a cast or a pattern, or hands `this` to other code stays one per request, and is now listed under `request-scope`.

    `llms.txt` of `@expressots/core` names `changes`.

- 3026c91: `expressots upgrade` shows what routes, parameters, statuses, guards and interceptors become on the v5 API. v4's route decorators become `@GET`…`@DELETE` with their schemas, status, guards and interceptors as options, and the handler takes one object. `id: number` becomes `z.coerce.number()`. Guard classes that read only the caller and the path, and interceptor classes that hand on what `next.handle()` gives, are rewritten; others stay blocked with a fix. In an application with an authenticator, each route v4 left open gets `public: true`.

    The report also names answers that change: 403 that becomes 401 where a guard runs before `@RequireAuthentication()`, a query value sent twice, and guards and interceptors that throw, catch or change the result.

- e9ad075: `expressots upgrade --write` moves the modules that are ready to the v5 API; the others stay on v4, on the same port. Once all have moved, the application class becomes `createApp()`, `main.ts` starts it with `serve()`, a new `src/env.ts` loads `.env` first, and `package.json`, `tsconfig.json` and `expressots.config.ts` follow. An application with an authenticator denies by default, and each route v4 left open says `public: true`.

    Each run changes all the files it names or none. The result must compile and pass `expressots check`, and every file must be committed in git first; if anything fails or stops it, each file goes back byte for byte. With a module still blocked it exits 1. It never runs `npm install`.

    The report names three more things: `body-parsing` where v4 was not told to read bodies, `error-shape` for the members v4's problem documents had besides RFC 9457's, and v4's authenticator class once nothing uses it. The preset `production` is no longer said to send CORS headers, and `cors()` is left out where the `cors` package is not installed, since v4 sent none there either.

    `llms.txt` of `@expressots/core` names `--write`.

- 99cefd0: `expressots containerize` replaces no file unless you add `--force`. It wrote every file again, so changes in a `Dockerfile`, a compose file, a Kubernetes file or a pipeline of `--include-ci` were lost.

    **If you run it again on purpose, to get new files, add `--force`.** Without it the command creates what is missing, keeps the rest, lists both and exits with 0.

    - `--env development` writes the development files alone, no longer the production `Dockerfile` and `docker-compose.yml`. With `kubernetes` or `--include-ci` the `Dockerfile` still comes with them. For both environments, use `--env all`.
    - In `package.json`, a `docker:setup`, `docker:build` or `docker:run` script that exists with another command stays, and the file keeps its indentation. `docker:build` and `docker:run` are added only where there is a `Dockerfile`.
    - It says when a kept file and a new one, such as a Dockerfile and its compose file, may not fit.
    - `expressots container-dev` names the command that creates the compose file it misses.

- 5866d1e: `expressots generate` writes code that compiles, loses no file and doubles no class name:

    - A v4 handler imports the class its event file exports, from where the file is: `g h EmailWelcome --event UserCreated` and `--event UserCreatedEvent` both import `UserCreatedEvent`.
    - With `opinionated: false`, a name that `scaffoldSchematics` gives to two schematics is used by neither. With the starter's map, `g s user/find` wrote its four files to `find.useCases.ts`, and only the module was left; it now writes `find.controller.ts`, `find.usecase.ts`, `find.dto.ts` and `find.module.ts`. Names given to one schematic stay.
    - A generated file no longer declares a name it imports, as `CreateModule` was after `g s order/create`: the folder goes in front, `OrderCreateModule`.
    - With `opinionated: false`, the class name no longer decides the route. The first `create` is `/create`, as before; a second one, `bill/create`, is `/bill/create`, where it was `/billcreate`.
    - When a class name is taken and there is no folder to put in front, `g` writes nothing, names the file that has the class, and prints a command that works. It wrote a second class of the same name.

- v5 preview, expressots upgrade and six security fixes for v4
- e2347d2: What a handler returns, in `micro()` and in `createApp()` from `@expressots/core/next`:

    - **Changed: a returned string is sent as `text/plain; charset=utf-8`**, not `text/html`: a string that quotes the request could run a script in a browser. To send HTML, return `new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } })`.
    - **A route's `status` holds for everything it returns but a `Response`**, which has its own. A string and an empty result ignored it: `status: 201` answered 200 and 204. Bytes, a `Blob` or a stream under a `status` were sent as JSON; they are now the body. With no `status`: 200, or 204 when nothing is returned.

    `expressots upgrade` reports a route that returns a string (`string-html`), and no longer reports `status-default` for a v4 `@Post` that returns a string or nothing, whose 201 now carries over. `expressots new --target cloudflare` describes strings as text in its `AGENTS.md`.

- 05e9c1e: `expressots generate` in a v4 project no longer gives two features the same class name. After `g s user-create`, `g s invoice-create` wrote a second `CreateController`, and the application did not start: "Two controllers cannot have the same name". It now writes `InvoiceCreateController`, `InvoiceCreateUseCase` and their DTOs, and says so. The first feature keeps the short name, and nothing changes while no name is taken.
- 6bea988: `expressots check` and `expressots inspect` read a v5 preview application (`preview: "v5"` in `expressots.config.ts`). They load `src/app.ts`, or the file `--app` names, through a small loader run by `tsx` or Bun, and never run `main.ts`: nothing listens, Studio does not start, and no provider's `bootstrap()` runs. `check` prints one line with the modules, controllers, routes, public routes and providers, or the framework's error with its EXP code; `--json` gives one object. `inspect` prints the routes with what they validate, their guards and interceptors, the providers, modules, event handlers and the authenticator; `inspect --json` prints `describe()` unchanged. v4 projects keep v4's behaviour.

    `createApp()` in `@expressots/core/next` stops with a new code, EXP1009, when two routes answer the same request: the same method and path, parameter names aside. The router kept both and served only the first, so the second's guards never ran.

- 6a0bc8b: `expressots check` in a v5 preview project warns of a controller that no module lists, also when no file imports it. It names the class, the file and the fix, and under `warnings` with `--json`; the check still passes, because the project may hold another application. Two controllers that share a class name are now counted as two.
- 6a0bc8b: `expressots generate` in a v5 preview project no longer gives two features the same class name. After `g s user-create`, `g s invoice-create` writes `InvoiceCreateController`, `InvoiceCreateUseCase` and their DTOs; it wrote a second `CreateController`. The first feature keeps the short name.
- 596c9ef: `app.describe({ schemas: jsonSchemaOf })`, with the new `jsonSchemaOf` of `@expressots/core/next`, adds to each route the JSON Schema of its `body`, `params`, `query` and `headers`, from the schema's own Standard JSON Schema support (zod 4.6 has it), as the route accepts them. `"x-incomplete"` marks what JSON Schema cannot say, such as a `refine()`, or a schema that has no JSON Schema. `describe()` without the option is unchanged, and a Worker that does not import `jsonSchemaOf` does not carry it.

    `expressots openapi` in a v5 preview project writes an OpenAPI 3.1 document from that description, without `@expressots/studio`: paths, parameters, bodies, declared statuses, the problem documents of 400, 401 and 403, and which routes are open. It never writes a role name, and stops when a schema holds a secret from the environment. `--fail-on-drift` names each route that changed. `--app` names the file that exports the application; `--src`, `--global-prefix` and `--api-version` are refused there. v4 projects keep v4's behaviour.

### Patch Changes

- 1638f86: `expressots check --json` has the framework's development warnings under `warnings`, such as `EXP3001` for `@validatedBody()` without a schema, as `{ code, summary, why, fix }`. Before, only the text output showed them. In a v5 project it also names the routes that change data and have no guard. A warning still passes: the exit code does not change.
- 6a0bc8b: The help of `expressots check`, and core's `llms.txt`, say what a passing check covers (modules, routes, dependencies) and what it does not: no provider's `bootstrap()` runs, so a wrong secret or an unreachable database passes. The check itself is unchanged.
- 05e9c1e: The warning of `expressots check` about a v5 controller in no module carries the code `EXP4002`, in the text and as `code` with `--json`. The code's description now covers v5 too: there the application starts, and the controller's routes answer 404.
- 7385f55: `expressots container-dev attach`, `shell`, `logs` and `start -c`, and `expressots dev -c`, exit with the code Docker Compose exits with. Until now they exited with 0 when Compose failed, so a script went on.

    - A stop with Ctrl+C is no failure and exits with 0. The command now waits until Compose has stopped the containers.
    - Where another signal ends Compose, the exit code is 128 plus its number, as in a shell: 137 for SIGKILL.
    - `container-dev shell` also exits with the code of the shell in the container, which Compose passes on.
    - Every action of `container-dev` exits with 1 when the compose file is missing, and names the command that writes one. `start -c` exits with 1 when Docker is not running.

- 7385f55: `expressots container-dev` works in a folder with a space, or any other character a shell reads, in its path: Docker Compose gets its arguments as a list, with no shell. So does `expressots profile image` with its image name.

    - `docker-compose` runs only where `docker compose` is not there. Until now it also ran after a `docker compose` command that had failed, so the failure showed twice.
    - `attach`, `shell`, `logs` and `start` in the foreground now fall back to `docker-compose` too. Where there is neither, they exit with 1 and say what to install.

- 7385f55: `expressots dev -c -b` rebuilds the containers and starts them. Until now it gave Docker Compose `--build` before `up`, which Compose refused with `unknown flag: --build`.

    - `docker-compose` runs only where `docker compose` is not there, no longer after any failure of it.
    - `expressots dev -c -d` exits with 1 when the containers do not start. It printed "Containers started in background" and exited with 0.
    - Where there is neither `docker compose` nor `docker-compose`, it says what to install.
    - It exits with 1 when Docker is not running, or when the compose file is missing and cannot be generated, or when `docker-setup.js` fails.
    - Its hints name `expressots container-dev stop` and `logs`, which also work where there is no `docker-compose`.

- 29611e3: `expressots dev -c` replaces no file. When `Dockerfile.development` or `docker-compose.development.yml` was missing, it wrote every Docker file again, so an edited `Dockerfile`, `docker-compose.yml` or `.dockerignore` was lost.

    It now creates only the development files that are missing, no production file, and lists which it created and which it kept. In a project with local packages it no longer adds scripts to `package.json`.

- 99cefd0: `expressots dev -c` runs the `docker-setup.js` of a project with local packages (`file:` or `link:`) before the first build. It waited for `package.docker.json`, which that script creates, so the first start failed until you ran the script by hand.

    It runs no `docker-setup.js` that is a link out of the project's folder, and none in a project without local packages.

- 29611e3: The scripts that `expressots migrate` writes from Heroku deploy to the application they set the variables of. Generate them again to get this.

    - Fly.io: `flyctl deploy` names the application in `FLY_APP_NAME`. Until now it went to the one in `fly.toml`.
    - Railway: `variables set` and `up` name the service in `HEROKU_APP_NAME`. Until now they went to the service the folder was linked to.
    - The commands in the checklists name it too.

- 29611e3: The scripts that `expressots migrate` writes from Heroku to Fly.io and Railway stop when they cannot read the application's variables. Until now they went on and deployed it without any.

    - `migrate.js` creates and deploys nothing, exits with 1, and names the reason and the command that fixes it. It still reads `.env.heroku` where Heroku cannot be asked; an empty one counts as not read.
    - When Heroku answers that the application has no variables, the script says so and deploys it.

    Generate the scripts again to get this.

- 99cefd0: The `migrate.js` that `expressots migrate` writes for Heroku stops when it cannot read a line of `.env.heroku`. It skipped the line, and the application ran with a variable missing.

    It creates and deploys nothing, exits with 1, and names the number of each such line and what is wrong, never what is in it. A value whose quote does not close on its line counts, as one over several lines. Empty lines and comments are fine. Generate the scripts again to get this.

- 7385f55: The scripts that `expressots migrate` writes from Heroku to Fly.io and Railway carry every variable over as it is. Until now `migrate.js` put the value in a shell line: a `$`, a backtick or a quote changed it, and could run a command. `migrate.sh` kept the quotes that Heroku puts around a value.

    - `migrate.js` gives the platform's CLI its arguments as a list, on Windows too. Where that CLI is a batch file that cmd.exe would have to read, a value it would change is not set, and is named.
    - No value is printed. What the platform's CLI prints while a variable is set is left out.
    - It reads the variables with `heroku config --json` and no longer writes them to `.env.heroku`. Without the Heroku CLI it still reads that file, as `heroku config --shell` writes it.
    - Names in lower case are no longer skipped.
    - When a variable could not be set, nothing is deployed. The script names it, says how to set it and how to deploy by hand, and exits with 1.
    - To Railway, it creates a service named after the Heroku application with `railway add`: a variable needs one, and `railway init` creates none. A second run in the same folder goes on with that project and service. When `init` or `add` fails, it stops and says what to do.
    - `migrate.sh` runs `migrate.js`.

    Generate the scripts again to get this. If an earlier run left a `.env.heroku`, delete it: it holds your secrets.

- 29611e3: `expressots openapi` in a folder with no application writes nothing, exits with 1 and says what is missing. Until now it wrote a document without routes and exited with 0, also with `--fail-on-drift`, and it could install `@expressots/studio` there.

    An application without routes still gets its document.

- e38d38c: `expressots upgrade` blocks every module where a helper puts a guard or an interceptor on a class that the call does not name, as in `const all = [MyController]; all.forEach(lock)`. The fix is the decorator on the class itself.
- e38d38c: `expressots upgrade` writes `import "./env"` with an empty line after it, so that "Organize Imports" of an editor leaves it first, and takes a project that has it already, as the starters now do, as it is. An import without names below that of `app.ts`, such as `import "./env"`, blocks: v5 builds the application when `app.ts` is imported, so it would come too late.

    The starters `application` and `application-with-events` load `.env` in `src/env.ts`, the first import of `src/main.ts`. A constant at the top of a file, such as `const SECRET = process.env.JWT_SECRET`, now sees `.env`; it was `undefined`, or the shell's value.

- e38d38c: `expressots upgrade` says the truth of a guard that returns `any`, now that v5 lets a caller in for `true` alone: v4 also let in for `1`, `"yes"` or a `GuardResult` that allows, so such a guard would refuse callers without a word. It still blocks, and the fix is to compare: `details.isStaff === true`. `details.isStaff as boolean` blocks too, since a cast changes nothing of what the field holds.
- e38d38c: `expressots upgrade`, on middleware and tests:

    - Middleware of a package it does not know, as `doorman()`, counts as possible authentication, like code of the project it cannot read: no route behind it is written `public: true`, and without an `Authenticator` those routes stay on v4. Packages that ask nobody who they are, such as `compression`, `morgan`, `helmet`, `cors`, `cookie-parser`, `body-parser`, `multer` and `express-rate-limit`, stay as they were. The finding says why, and what to do if the middleware refuses nobody.
    - Middleware accepted with `--without` gets one `middleware-dropped` finding, not two. Without an `Authenticator` it names the routes that stay on v4 for it, and no longer says that they are open.
    - `setupAuthorizationForExpress(container, undefined, …)` is no unknown option.
    - `v4-test` says to set the variables of tests at the top of `jest.config.ts`, as the v5 template does. It works for both halves. A `setupFiles` file is named where the config is JSON or Vitest's.

- cdbe794: Corrections to `expressots upgrade` from a second trial:

    - A list of modules with comments no longer stops it with "two edits of src/app.ts overlap" when some modules stay on v4. Every comment is kept once.
    - The fix of `shared-class` for what v4's authenticator uses can be followed: a copy listed in a module is not asked to be copied again.
    - `type-error` says "may be missing" only for a value that may be. For `@principal()` it says `Principal<Account>`, for the whole query `@validatedQuery(schema)`.
    - `shadowed-route` also compares modules something else blocks. What can only come later, a `type-error`, is announced once in `notes`.
    - `@injectable()` on a base class is taken away, not blocked. A handler that only throws is not `empty-get`. An application that extends a class of the project is named with what to do, exit status 2. `@cookies()` is offered only where v4 parses cookies.
    - Named now: text class-validator turned into a number, two parameters in one part of a path, a returned `Buffer`, a redirect with no body, and where the message of an error goes without exception filters.
    - `middleware-dropped` no longer calls a route open that another middleware keeps closed, and covers middleware that changes the request.
    - `class-schema` says whether v4 applies the rules of a class that only a type names, and `.nullish()` for `@IsOptional()`. A caller cast to a class in a guard gets the advice of `Principal<Account>`.
    - The text asks for an `Authenticator` once, with every controller that needs it. `--json` keeps one finding for each module, and `about` says how each begins.

- cdc1059: In a v5 preview project, `expressots generate config` points to the `defineEnv()` schema in `src/env.ts`, and `expressots generate middleware` says that a route takes `middleware` of its own too.
- 6a0bc8b: `expressots llms` in a v5 preview project (`preview: "v5"`) prints the v5 API: how to write a route, a module and the application, then the v5 sections of the installed `llms.txt`. It opened with v4's guidance, which has an agent write v4 code. v4 projects get the file unchanged.
- 84e8480: **Changed:** `expressots prod` starts the application with `NODE_ENV=production`. Before, it set nothing, so the application ran as in development: the Studio agent started and recorded request bodies. Another explicit value, such as `NODE_ENV=staging`, is kept; `development` is not.
- f1b5cde: `expressots check` and `expressots inspect` read a v5 preview project's `.env`, as its `dev` and `prod` scripts do. An `app.ts` that checks its environment variables when it is loaded failed `check` when a variable was only in `.env`, and passed with a wrong value there. The file is the one beside `expressots.config.ts`, also when the command runs in a subfolder; a variable already set in the shell wins. v4 projects keep v4's behaviour.
- 3b6d541: `expressots openapi --fail-on-drift` in a v5 preview project writes nothing, whether it passes or fails. When it passed it wrote the document again, and dropped what was added by hand, such as `servers`. v4 projects do not change.
- cdc1059: `expressots openapi` in a v5 preview project describes a body with a file among its fields (`z.file()`, or a list of them) as `multipart/form-data`, not `application/json`. A route with a `maxBodySize` of its own lists the 413 problem document. For such routes `--fail-on-drift` reports a change until the document is written again.
- Updated dependencies [0c2f48e]
- Updated dependencies
    - @expressots/shared@4.6.0

## 4.5.2

### Patch Changes

- ExpressoTS 4.5.2 fixes two things: console.error(err) in an application class prints the error and its stack again instead of {} (most visible in production with Express 5.3.0), and a validation error now names a key the schema doesn't allow in its field.
- Updated dependencies
    - @expressots/shared@4.5.2

## 4.5.1

### Patch Changes

- `@expressots/micro` on AWS Lambda without `NODE_ENV` now answers errors as production, with no error messages or nearby routes leaked, matching core; and `cloudflareBindings<Env>()` in adapter-express accepts optional bindings under `strictNullChecks`.
- Updated dependencies
    - @expressots/shared@4.5.1

## 4.5.0

### Minor Changes

- de2d210: `expressots new` with the Cloudflare target generates a Worker built on `@expressots/micro`: handlers take the Fetch `Request` and `ctx` and return the response, and the default export is `{ fetch: app.handler }`. The Worker needs no `nodejs_compat` flag and builds to 6.1 KiB gzip, where the Express-based one was about 202 KiB. It depends on `@expressots/micro` alone, at the version of the release.

    Gone with Express: the `iconv-lite` shim and its two aliases, the `nodejs_compat` flag, and Node's types in `tsconfig.json`, so a Node API used by mistake is a type error rather than a failure on workerd. `AGENTS.md` and the README describe the new API, and the generated test checks that a missing route is answered with a problem document.

    Projects created before are unchanged: `micro()` and `cloudflareAdapter` in `@expressots/adapter-express` work as they did.

- 4.5.0: a new fetch-native runtime, `@expressots/micro`, with typed Cloudflare bindings and a Node adapter. New Cloudflare Workers are built on it at 6 KiB, against about 202 KiB, with no `nodejs_compat`. Workers and Lambda with no `NODE_ENV` no longer send error details to clients. Existing applications are otherwise unchanged.

### Patch Changes

- 0a8adae: A Cloudflare Worker with no `NODE_ENV` answers errors as production. A Worker has no `NODE_ENV` unless one is configured, and an unset one used to count as development, so a deployed `micro()` application sent an unexpected error's message, and with no error handler its stack trace too, to the client, and listed the routes close to a path that matched none.

    - `isProductionEnvironment()` in `@expressots/core` decides it for everything an error response may tell: `NODE_ENV` when it is set, and production on Cloudflare Workers when it is not. Elsewhere an unset `NODE_ENV` is still development.
    - To keep detailed errors under `wrangler dev`, set `NODE_ENV=development` in `.dev.vars`. `expressots new` with the Cloudflare target now writes that file, and keeps it out of git.

- Updated dependencies
    - @expressots/shared@4.5.0

## 4.4.1

### Patch Changes

- 2fa89e2: `expressots inspect` reports the module and the middleware of an application as `expressots new` makes it.

    For every new application, and for every template and example, it said "0 middleware, 0 modules". The scan counted a module only when it was given a name (`export const UserModule = CreateModule([...])`) and a middleware only when it was a class of the project. A new application has neither: its module is written where it is given to the container, `configContainer([CreateModule([AppController])])`, and its middleware is set up by calls such as `this.Middleware.applyPreset("api")`.

    Both are reported now:

    - **Modules with no name** are listed as `(inline)`, with the file and line of the `CreateModule(` call and the classes they list. A named module in their list stands for its members.
    - **Middleware set up through the middleware service** is listed by what the call sets up (`preset api`, `parse`, `security`, `errorHandler`, the name of what is given to `add()`, the name given to `register()`), with the call as written, its file and line, and the scope `global` or `registered`. A preset is reported by its name: the report says what the source declares, not what the framework registers for it.
    - A middleware class handed to `Middleware.add()` is reported with the scope `global`.

    In the JSON report these are new entries in `middleware` and `modules`, with new optional members: `call` and `line` on a middleware, `line` and `inline` on a module. Named modules gain `line`. `schemaVersion` stays 1: nothing was renamed or removed. A commented-out call or an example in a doc comment is not reported.

    The Architecture Map of Studio draws what it drew: a box for each named module and a node for each middleware class. One detail of it can change: a class handed to `Middleware.add()` is marked as global from the scan, where it used to wait for the running application to say so.

- e02364c: `expressots inspect` reads the routes of an application built with `micro()` or `createMicroAPI()`.

    It printed six zeroes for such a project: the scan read decorators, and these applications register their routes and middleware by calling functions. The calls are read now. For the `micro` template:

    ```text
    0 controllers, 3 routes, 0 services, 0 providers, 1 middleware, 0 modules. Read from ./src; nothing was run.

    Routes
      GET   /        app -> (inline)
      POST  /echo    app -> (inline)  (body EchoSchema)
      GET   /health  app -> (inline)

    Middleware
      errorHandler  (global, src/api.ts:15)
    ```

    - **Routes.** `app.get()`, `post()`, `put()`, `patch()` and `delete()` on an application built with `micro()`, and `Route.get()` and its like, `Route.define()` included, on one built with `createMicroAPI()`. Each has its method, its path with the application's prefix (`micro({ globalPrefix })`, `setGlobalRoutePrefix()`), the name of its handler or `(inline)`, its middleware, and the schema given to `validateBody()` as its body.
    - **Middleware.** `app.use()` and `app.setErrorHandler()`, listed like the middleware an application class sets up. A middleware mounted under a path, `app.use("/admin", requireAdmin)`, has the scope `path`.
    - **Across files.** The application is followed where it is imported by its name, where it is handed to a function as a `MicroApp`, and through chained calls.

    In the JSON report such a route has an `app` member, what it is registered on, and no `controller`: it has none. A route declared on a controller is reported as before. `schemaVersion` stays 1.

    What cannot be read is said, in `notRead` and under "Not in this report": a route whose path is not written as a string, and an application on which no route was found, because it is reached under a name the scan does not follow.

- Introspection and Route performance adjustments
- Updated dependencies
    - @expressots/shared@4.4.1

## 4.4.0

### Minor Changes

- 64ed89b: `expressots check` tells you whether the application would start, without starting it.

    It runs the project's entry point the way `expressots dev` does, as a check
    run: the framework builds the container, runs the application's configuration
    and resolves every controller with its dependencies, then exits before it
    would listen. A wiring mistake is reported as the error a real start would
    raise, with its code and fix (`EXP1001`, `EXP1002`).

    - No port is opened and nothing is stopped, so it is safe next to a running
      dev server and usable in CI.
    - Exit status `0` when the check passes, `1` when it does not.
    - `expressots check --json` prints one JSON object: the counts of controllers,
      routes and providers on success, or the error with its code, requester,
      dependency chain and fix.
    - `--timeout <seconds>` (default 60) stops an application that never finishes
      starting.

    Without the CLI, the same run is `EXPRESSOTS_CHECK=1` in front of the command
    that starts the application, e.g. `EXPRESSOTS_CHECK=1 node dist/main.js`.
    `EXPRESSOTS_CHECK_RESULT=<file>` also writes the outcome to a file as JSON.

    It finds what starting finds. The application's own startup code runs, so a
    provider that connects to a database in its constructor still connects.
    `postServerInitialization()` is not called, and Studio is not started.

    `@expressots/core` exports `isCheckRun()`, `reportCheckResult()` and
    `describeCheckFailure()` for adapters.

- 512eb61: New projects and generated endpoints validate their input and answer errors as JSON.

    **`expressots g service` and `expressots g dto` write a schema.** A generated
    endpoint typed its body with an empty interface, which does not exist at
    runtime, so nothing could check the body against it. The generators now look at
    the project's `package.json` and write the request DTO in the validation
    library it has, and the controller names it in `@validatedBody`:

    | Installed                             | The request DTO is                              | The controller takes                      |
    | ------------------------------------- | ----------------------------------------------- | ----------------------------------------- |
    | zod                                   | `z.object({})` with the type inferred from it   | `@validatedBody(CreateUserRequestSchema)` |
    | class-validator and class-transformer | a class                                         | `@validatedBody(CreateUserRequestDTO)`    |
    | yup                                   | `yup.object({})` with the type inferred from it | `@validatedBody(CreateUserRequestSchema)` |
    | none of them                          | the interface, as before                        | `@body()`, as before                      |

    zod is used when more than one is installed. With none installed the output is
    what it was, and the command says how to get a checked body (`npm install zod`,
    then generate again). `I<Name>RequestDTO` is exported in every case, so a use
    case that imports it needs no change. Files already in a project are not
    touched.

    **`expressots new` starts on the safe path.** The `application` and
    `application-with-events` templates now:

    - call `this.Middleware.setErrorHandler({ problemJson: true })`, so every
      failure is answered as `application/problem+json`;
    - ship one validated endpoint, `POST /api/echo`, with a zod schema in
      `@validatedBody`, and tests for a valid body, a rejected body and a missing
      route;
    - depend on zod;
    - import test helpers from `@expressots/core/testing`.

    Their `AGENTS.md` describes both patterns.

- 5740bed: `expressots inspect` prints the project's structure in one call: routes, controllers, services, providers, middleware, modules, and who asks the container for what.

    Until now that picture existed only in the Studio UI, or had to be pieced
    together by reading the source file by file. `expressots inspect` prints it as
    text; `expressots inspect --json` prints one JSON object and nothing else, so it
    can be piped into a parser.

    - Read from source: nothing in the project is executed, and no application has
      to be running. It shows what the code declares.
    - Routes are listed as the application serves them, with the global prefix
      applied, each with its controller, handler, file and line, and the class of
      its body when one is declared.
    - File paths are relative to the project and every list is sorted, so the
      output is the same on any machine and can be compared between runs.
    - `--src <path>` picks the folder to scan (default `./src`). A folder that
      does not exist is an error, not an empty report.

    It needs `@expressots/studio` in the project and does not install it for you.

    The report carries `"schemaVersion": 1`. Fields may be added without changing
    it; a renamed or removed field will change it.

- Errors that say what to change, check and inspect, one JSON error shape.

### Patch Changes

- bb563dd: `expressots check` stops the application when it times out, and always returns.

    The command starts a launcher (`tsx`, or a `.cmd` file on Windows), and the
    launcher starts the application. On a timeout only the launcher was stopped.
    An application that ignored the request to end kept running, and because it
    still held the launcher's output open, the command waited on it and never
    returned. A timed-out check now ends the launcher together with every process
    it started, asks first and insists after two seconds, and reports the timeout
    once they are gone.

- d4a92e2: Raise dependency versions to patched releases.

    - `@expressots/cli`: `cross-spawn` 7.1.2 (command injection on Windows when
      spawning batch files) and `glob` 14.0.7.
    - `@expressots/adapter-express`: `qs` ^6.16.1.
    - `@expressots/studio-agent`: `glob` ^14.0.6.

- Updated dependencies
    - @expressots/shared@4.4.0

## 4.3.1

### Patch Changes

- Studio accepts local connections only and no longer records credentials.
- Updated dependencies
    - @expressots/shared@4.3.1

## 4.3.0

### Minor Changes

- f7592b3: Add `expressots llms`, which prints the installed `@expressots/core` package's
  `llms.txt` (guidance for AI coding tools, including the v3 names removed in
  v4) so it matches the version the project actually uses. `--package` selects
  another package.
- f1a3ae4: `expressots dev` and `expressots prod` run the app with Bun when the project
  uses Bun (a `bun.lock` is present) and the `bun` binary is installed:
  `bun --watch` in dev, `bun <compiled entrypoint>` in prod. Node remains the
  default otherwise. Override with `--runtime node|bun` or
  `EXPRESSOTS_RUNTIME`.
- Release v4.3.0

### Patch Changes

- Updated dependencies
    - @expressots/shared@4.3.0

## 4.2.1

### Patch Changes

- 2b5fced: Alias `iconv-lite` out of Cloudflare Worker builds — roughly 195 KiB gzipped.

    `express` imports `body-parser`, which imports `iconv-lite` to decode request
    bodies in non-UTF-8 charsets. On Node it loads encoding tables through dynamic
    `require`, so you pay only for what you use; a Workers build cannot do that, so
    every table is bundled — including 424 KiB of CJK codecs.

    None of it is reachable on this target. The adapter parses request bodies
    itself and Express's body middleware is disabled, so body-parser's read path
    never executes. The scaffold now generates `src/shims/iconv-lite.cjs` and
    aliases the module to it.

    The shim throws rather than returning plausible values: reaching it means
    something is genuinely wrong on this runtime, and a named error is more useful
    than silently mis-decoded bytes. It is CommonJS because `raw-body` and
    `body-parser` reach it through `require()`, and an ESM shim breaks their
    interop under Vitest.

    The alias is declared in **both** `wrangler.toml` and `vitest.config.mts` —
    the Vitest pool does not read `wrangler.toml`, and without the second entry the
    suite would run against the real `iconv-lite` while the deployed Worker ran
    against the stub.

    Combined with the log-buffer extraction, a scaffolded Worker goes from
    537.36 KiB gzipped to 202.14 KiB — a 62% reduction. Node projects and the
    untargeted `micro` template are unaffected.

- Release v4.2.1
- Updated dependencies
    - @expressots/shared@4.2.1

## 4.2.0

### Minor Changes

- f4906bb: Add Cloudflare Workers as a scaffold target for ExpressoTS micro projects,
  including Wrangler configuration, runtime-aware documentation, and Worker
  handler tests. The target is selectable both with `--target cloudflare` and
  from the interactive `expressots new` wizard when the micro template is
  chosen.

    Harden Cloudflare request-body handling and keep path-alias registration
    compatible with bundled ESM output.

    Cloudflare adapter request bodies are now parsed according to their content
    type. JSON and URL-encoded bodies remain structured values, while text and
    requests without a content type are passed to handlers as strings.

    Partially addresses #945. Thanks @xgame92 for the contribution.

- d9e96bb: Request fidelity on Cloudflare Workers, and Worker tests that run on workerd.

    **Binary and multipart bodies survive intact (#949).** The adapter read every
    body with `request.text()`, UTF-8 decoding arbitrary bytes — any invalid
    sequence became `U+FFFD` and the original was unrecoverable, silently. File
    uploads were impossible. Bodies are now read as bytes and only decoded when the
    content type is textual; anything else reaches `req.body` as a `Buffer`.
    `multipart/form-data` is parsed with the runtime's native `FormData`, with file
    parts exposed as `{ filename, contentType, size, data }`.

    **Duplicate and bracketed keys match Node (#949).** Query strings and
    urlencoded bodies now go through `qs`, the parser
    `express.urlencoded({ extended: true })` uses. Previously `?tag=a&tag=b` gave
    `{ tag: "b" }` on Workers and `{ tag: ["a","b"] }` on Node, so the same handler
    returned different data depending on where it was deployed. `qs` is already in
    the Worker bundle via Express, so this costs no bundle size.

    **Request bodies are capped (#949).** Bodies over 1 MiB are rejected with
    **413**, checked against `content-length` before reading. A Workers isolate has
    128 MB of memory and Cloudflare accepts bodies up to 100 MB, so an unbounded
    read was an availability hazard. Configure with
    `cloudflareAdapter(app, { maxBodySize })`; `0` disables it.

    **Cloudflare scaffolds test on workerd, not Node (#952).** The target now
    generates Vitest with `@cloudflare/vitest-pool-workers` instead of Jest, plus a
    `vitest.config.mts` pointed at `wrangler.toml`, and specs that drive the Worker
    through `SELF.fetch()`. Node-hosted tests were wrong in both directions:
    `undici` omits `content-length`, so Express body middleware short-circuited and
    a Worker that failed every request in production tested green; and `undici`
    rejects a 204 response body that workerd accepts, so a correct endpoint failed
    its own suite. The generated `tsconfig.json` moves to
    `module: esnext` / `moduleResolution: bundler`, which a Workers project wants
    anyway and which Node10 resolution could not provide.

    **CLI: `expressots new` no longer crashes in a narrow terminal (#955).**
    `centerText` passed a negative count to `" ".repeat()`, throwing a `RangeError`
    _after_ the scaffold had completed and reported success — leaving a working
    project alongside a stack trace and a non-zero exit code.

    **Build: `turbo run build test` no longer races (#956).** The `test` task
    declared only `^build` (upstream packages), so `@expressots/cli`'s tests could
    spawn `bin/cli.js` while its own build was deleting that directory.

- Cloudflare workers + small fixes on adapter

### Patch Changes

- 471b754: Bump `degit` from 2.8.4 to 2.8.6, resolving GHSA-77c7-pq4r-6mcq / CVE-2026-11572
  (command injection via unsanitised `child_process.exec` in `_cloneWithGit()` and
  `fetchRefs()`). 2.8.6 switches those call sites to `execFile`, removing the shell.

    The CLI's own usage was not exploitable: both `degit()` call sites hardcode the
    `expressots/templates` repository, so the only value reaching an exec sink
    (`repo.url`) was never user-controlled, and the user-supplied
    `EXPRESSOTS_TEMPLATE_REF` ref is only ever compared in JS, never interpolated
    into a command. This bump clears the advisory for downstream scanners.

- 1dab8bc: Serverless adapters: response fidelity, working lifecycle hooks, and a loud
  guard for body-parsing middleware.

    **Adapters accept a `MicroApp` directly.** `cloudflareAdapter(app)`,
    `vercelAdapter(app)` and `awsLambdaAdapter(app)` now unwrap `getApp()` as well
    as `getExpressApp()`. Passing a `MicroApp` previously handed Express an object
    that was not an Express app, failing deep inside the router rather than at the
    call site. `app.getApp()` keeps working.

    **Response fidelity (#948).**

    - Multiple `Set-Cookie` headers no longer collapse into one comma-joined value,
      which broke every cookie-based session. Cloudflare emits them via
      `Headers.append()`; Lambda emits them in `multiValueHeaders`.
    - `res.statusCode = 201` is honoured on Cloudflare. It was tracked in a closure
      only `res.status()` wrote to, so direct assignment — ordinary Express, and
      what several third-party middlewares do internally — was silently dropped.
    - 204/205/304 responses carry no body. Passing an empty Buffer is tolerated by
      workerd but throws under Node/undici, so a 204 endpoint passed in production
      and failed in its own Jest suite.

    **`setErrorHandler` and the RFC-7807 404 work on serverless targets (#950).**
    Both were installed inside `listen()`, which serverless adapters never call, so
    `setErrorHandler` type-checked and did nothing. `micro()` now finalizes its
    middleware stack on the first request, so hosting makes no difference.
    Registration is idempotent, and the handler is resolved at request time so
    `setErrorHandler` still takes effect if called late.

    **Body-parsing middleware fails loudly instead of at runtime (#951).**
    `micro()`'s auto-parsers stand down when a Cloudflare or Lambda adapter is
    attached, so the default `micro()` config now works on Workers without
    `autoParseJson: false`. Explicitly registering `express.json()`,
    `express.urlencoded()`, `express.text()`, `express.raw()`, `multer()` or
    `compression()` on those targets throws a named error at adapter construction —
    which in a Worker is module scope, so it surfaces at `wrangler dev` startup
    rather than as a 500 on every request.

    `vercelAdapter` is deliberately exempt from that guard: Vercel supplies a real
    Node request/response pair, so body parsers work there normally. Its error
    responses no longer leak `err.message` to the client, matching the other
    adapters.

    The Cloudflare scaffold drops the now-unnecessary `autoParseJson: false` line,
    and its README and `AGENTS.md` describe the constraint rather than the
    workaround.

- Updated dependencies
    - @expressots/shared@4.2.0

## 4.1.1

### Patch Changes

- Readme tags update
- Updated dependencies
    - @expressots/shared@4.1.1

## 4.1.0

### Minor Changes

- Project monorepo & small fixes

### Patch Changes

- Updated dependencies
    - @expressots/shared@4.1.0

## [4.0.0](https://github.com/expressots/expressots-cli/compare/4.0.0-preview.3.4...v4.0.0) (2026-07-16)

Stable release. `expressots new` now resolves templates from the `expressots/templates#v4.0.0` tag.

### Breaking Changes

- **engines:** minimum Node.js is now 20.19.0.

### Bug Fixes

- **tests:** the degit invocation test now derives the expected ref from the real package version and exercises the actual template-ref resolution, including the `EXPRESSOTS_TEMPLATE_REF` override.
- **tests:** pricing-manager tests are isolated from the real `~/.expressots` disk cache.

### Build System

- `strictNullChecks` enabled and all resulting errors fixed.
- removed unused dependencies (`semver`, `shx`, `reflect-metadata`, `@codecov/vite-plugin`) and the decorator tsconfig flags (the CLI has no decorators).
- TypeScript 7-clean config: `module`/`moduleResolution` `node16` with explicit `rootDir`. Toolchain remains TypeScript 5.x.
- published manifest is stripped of dev-only fields by `release:prepare`.

### Code Refactoring

- deleted the dead `src/index.ts` library facade and the placeholder test; renamed `nonopininated-cmd.ts` to `nonopinionated-cmd.ts`.

## [4.0.0-preview.3.4](https://github.com/expressots/expressots-cli/compare/4.0.0-preview.3.3...4.0.0-preview.3.4) (2026-06-13)

### Features

- **dev:** improved file watching and environment handling for `expressots dev` ([9caaac3](https://github.com/expressots/expressots-cli/commit/9caaac3))

### Bug Fixes

- **new:** scaffold the pnpm `allowBuilds` config only when pnpm is the selected package manager ([98239b8](https://github.com/expressots/expressots-cli/commit/98239b8))

### Code Refactoring

- **cli:** removed the Node.js version check from project creation; the `engines` field is the single source of truth ([612d684](https://github.com/expressots/expressots-cli/commit/612d684))

### Build System

- declared `files` in package.json so published artifacts contain only README, LICENSE, CHANGELOG, and the `bin` output ([a0de8cd](https://github.com/expressots/expressots-cli/commit/a0de8cd))

## [4.0.0-preview.3.3](https://github.com/expressots/expressots-cli/compare/4.0.0-preview.3.2...4.0.0-preview.3.3) (2026-06-10)

### Features

- **openapi:** new `expressots openapi emit` command for generating OpenAPI specs ([3a22c20](https://github.com/expressots/expressots-cli/commit/3a22c20))

## [4.0.0-preview.3.2](https://github.com/expressots/expressots-cli/compare/4.0.0-preview.3.1...4.0.0-preview.3.2) (2026-06-06)

- Republish of 4.0.0-preview.3.1 with no code changes.

## [4.0.0-preview.3.1](https://github.com/expressots/expressots-cli/compare/4.0.0-preview.3...4.0.0-preview.3.1) (2026-06-06)

### Features

- **cli:** structured, grouped help screens for top-level and per-command help, with detailed choices and descriptions ([e1e4507](https://github.com/expressots/expressots-cli/commit/e1e4507), [21f59b4](https://github.com/expressots/expressots-cli/commit/21f59b4))
- **dev/build/prod:** graceful shutdown process management; the parent process now waits for all child processes to exit ([bf8b647](https://github.com/expressots/expressots-cli/commit/bf8b647))
- **cicd:** package-manager-aware command generation (npm, yarn, pnpm, bun) across all supported CI/CD platforms, with improved lockfile handling ([7e6b4ec](https://github.com/expressots/expressots-cli/commit/7e6b4ec))

### Bug Fixes

- **new:** middleware preset placeholder and preset files are applied before `npm install`, so a failed install still leaves a runnable scaffold ([ba03a33](https://github.com/expressots/expressots-cli/commit/ba03a33))
- **security:** upgraded release-it 17 to 20, @release-it/conventional-changelog 8 to 11, and inquirer 8.2.6 to 8.2.7 ([f96f02c](https://github.com/expressots/expressots-cli/commit/f96f02c))
- **cli:** deterministic help output in tests via `NO_COLOR` ([4c99278](https://github.com/expressots/expressots-cli/commit/4c99278))

### Code Refactoring

- **containerize:** structured output, warnings, and clearer error messages during containerization ([3820955](https://github.com/expressots/expressots-cli/commit/3820955))
- **info:** async `infoForm` with more detailed OS information ([4ceec78](https://github.com/expressots/expressots-cli/commit/4ceec78))

### Continuous Integrations

- issue template refresh and Expressots Project sync workflow ([9958a2e](https://github.com/expressots/expressots-cli/commit/9958a2e))
- lint-staged plus husky hooks for pre-commit lint and format ([e2e8953](https://github.com/expressots/expressots-cli/commit/e2e8953), [b118edf](https://github.com/expressots/expressots-cli/commit/b118edf))

## [4.0.0-preview.3](https://github.com/expressots/expressots-cli/compare/3.0.0...4.0.0-preview.3) (2026-05-25)

Part of the ExpressoTS **v4.0.0 preview bundle**. See the [v4.0.0 release notes](https://expresso-ts.com/docs/4.0.0/prologue/release) and the [CLI reference](https://expresso-ts.com/docs/4.0.0/cli/overview) for the full picture.

### Features

- **new templates + presets:** `expressots new` accepts `--template application | micro` and `--preset api | web | graphql | microservice | minimal`. The `application` and `micro` templates have been modernised end-to-end.
- **v4 schematic set:** `generate` now scaffolds `controller`, `usecase`, `dto`, `module`, `provider`, `entity`, `middleware`, `interceptor`, `event`, `handler`, `guard`, `config`. Supports folder/subfolder/resource paths, shorthand, trailing-slash semantics, and the `opinionated` vs. non-opinionated layout switch.
- **provider management:** `expressots add`, `remove`, `create` with lockfile-aware package-manager detection (npm, yarn, pnpm).
- **scripts runner:** `expressots scripts` for interactive (and direct) script execution with package-manager detection.
- **studio integration:** `expressots studio` auto-installs `@expressots/studio` on first use, launches the UI, opens the browser, and probes the studio-agent.
- **containerize:** `expressots containerize` for Docker / Compose / Kubernetes outputs with presets, project analyser, and `--include-ci`.
- **profile:** `expressots profile` with `container` / `image` / `optimize` / `report` actions; Trivy integration for image security scans.
- **cicd:** `expressots cicd` with `init` / `generate` / `list` / `validate` actions targeting GitHub Actions, GitLab CI, CircleCI, Jenkins, Bitbucket, Azure DevOps; `basic` / `comprehensive` / `security-focused` strategies.
- **migrate:** `expressots migrate` with `init` / `generate` / `list` / `analyze` actions and supported paths Heroku → Railway, Docker Compose → Kubernetes (more on the roadmap).
- **costs:** `expressots costs` with `estimate` / `compare` / `optimize` / `pricing` / `update` / `info` actions for cloud cost forecasting.
- **container-dev:** `expressots container-dev` (`start` / `stop` / `attach` / `shell` / `status` / `logs`) for a docker-compose-based development workflow.
- **info + resources:** `expressots info` (project, OS, Node, CLI versions) and `expressots resources` (cheat sheet for every command + schematic).
- **dev / build / prod:** `dev` runs `tsx --watch`, `build` rewrites path aliases during emit, `prod` runs the built output via plain `node`.

### Bug Fixes

- `expressots new` no longer ships `nodemon` in template devDependencies (v4 uses `tsx --watch`).
- `expressots scripts` correctly detects bun's absence and falls back to npm / yarn / pnpm based on the lockfile.
- `BUNDLE_VERSION` is now derived from the CLI's own `package.json` (was hardcoded). `expressots --version` and `expressots info` now always match the published artifact.
- `expressots new` and `expressots create` now degit a templates tag matching the CLI version (`v${BUNDLE_VERSION}`) rather than the moving `feature/v4.0` branch / a stale `v4.0.0-preview.1` tag. CLI releases and template tags now move together.
- `expressots new` and `expressots create` now print the _actual_ underlying error (e.g. `MISSING_REF`, `EACCES`, `DEST_NOT_EMPTY`) instead of the historical catch-all `"Project already exists or Folder is not empty"`. The "folder not empty" message is still emitted, but only when that's truly the cause.
- During the preview window — when the matching `vX.Y.Z` templates tag has not yet been pushed to GitHub — `expressots new` / `expressots create` automatically fall back to the `feature/v4.0` branch and warn, rather than failing opaquely. The fallback is gated to preview/alpha/beta/rc CLI builds.
- New `EXPRESSOTS_TEMPLATE_REF=<branch-or-tag>` environment variable lets users override the templates ref for either command (e.g. for testing a forked or in-flight template revision).
- `chalk` moved from `devDependencies` to `dependencies` — fixes `Cannot find module 'chalk'` on a fresh `npm install -g @expressots/cli`.
- `@expressots/shared` moved from `devDependencies` to `dependencies` for the same reason.

### Build System

- `expressots-cli` now requires Node.js 20.19.0+.
- `release-it` upgraded to 17.6.0 with `@release-it/conventional-changelog@8.0.1`; commit message normalised to `chore(release): ${version}` for consistency with the rest of the framework.

## [3.0.0](https://github.com/expressots/expressots-cli/compare/3.0.0-beta.3...3.0.0) (2024-12-04)

### Bug Fixes

- remove publish script from package.json ([d5bf2e5](https://github.com/expressots/expressots-cli/commit/d5bf2e58a06ba39a5a84272ff33b08e976ed2c28))
- update commit message format in release-it configuration ([757b76a](https://github.com/expressots/expressots-cli/commit/757b76a5775a94ea607004b94862e216a4c1afd2))
- update package version to 3.0.0 and adjust BUNDLE_VERSION in CLI ([23ef462](https://github.com/expressots/expressots-cli/commit/23ef462d6c7b108bab74529befa22d592493b1ad))
- update package versions and improve error handling in CLI commands ([cb94a4a](https://github.com/expressots/expressots-cli/commit/cb94a4a8f75132380b6ed450a95dd0ad7d56a20a))

## [3.0.0-beta.4](https://github.com/expressots/expressots-cli/compare/3.0.0-beta.3...3.0.0) (2024-12-03)

### Bug Fixes

- remove publish script from package.json ([d5bf2e5](https://github.com/expressots/expressots-cli/commit/d5bf2e58a06ba39a5a84272ff33b08e976ed2c28))
- update package versions and improve error handling in CLI commands ([cb94a4a](https://github.com/expressots/expressots-cli/commit/cb94a4a8f75132380b6ed450a95dd0ad7d56a20a))

## [3.0.0-beta.3](https://github.com/expressots/expressots-cli/compare/3.0.0-beta.2...3.0.0) (2024-11-28)

### Bug Fixes

- remove unnecessary blank line in project form function ([0388598](https://github.com/expressots/expressots-cli/commit/0388598c7330509d824e7c8be3cbb1bf63279976))
- update coverage collection pattern in Jest configuration ([4e658cc](https://github.com/expressots/expressots-cli/commit/4e658ccd36f3dfcec0d9089515d57d883207d4c9))

### Code Refactoring

- clean up VSCode settings fix template option for non-op ([054afe1](https://github.com/expressots/expressots-cli/commit/054afe1efca226b5e85559ee5e5b2e1d34dc3776))
- reorganize imports and simplify package manager install arguments ([4a7d259](https://github.com/expressots/expressots-cli/commit/4a7d259ab0da48701782ea88af4ce9f7b2bb4c23))

## [3.0.0-beta.2](https://github.com/expressots/expressots-cli/compare/3.0.0-beta.1...3.0.0) (2024-11-24)

### Features

- update project templates and improve configuration loading for CLI commands ([3553639](https://github.com/expressots/expressots-cli/commit/3553639f2a507c9423985ca7177246324bebdecd))

## [3.0.0-beta.1](https://github.com/expressots/expressots-cli/compare/1.12.0...3.0.0) (2024-11-19)

### Features

- add alias for CLI command and improve module import syntax ([95fd9e6](https://github.com/expressots/expressots-cli/commit/95fd9e64dcd0141a3dcd519d0c7138e624a14858))
- add env configuration from shared ([880d405](https://github.com/expressots/expressots-cli/commit/880d40537fe5e5459023a3bf0faf41a2568ae494))
- add remove provider command and enhance add provider functionality ([9a29024](https://github.com/expressots/expressots-cli/commit/9a2902456b1fc7c795ccec60420767bccbfd637e))
- add shared lib as deps & remove config ([185efad](https://github.com/expressots/expressots-cli/commit/185efadd86279c21ccb74a6ae4afa59f9d2e7dad))
- add test dir ESLint & update Jest config for improved testing structure ([fc3f48d](https://github.com/expressots/expressots-cli/commit/fc3f48df45d4e16fa86512adb1a107833950d8a0))
- enhance pm install proc with improved command handling and progress feedback ([2447b21](https://github.com/expressots/expressots-cli/commit/2447b21354d680c19bc59de33c820ad8cd061737))
- migrate from Vitest to Jest for testing framework ([124a4ec](https://github.com/expressots/expressots-cli/commit/124a4ecaa58279eb8f31b8dc934127615d6064a7))
- refactor string case utilities and update dependencies ([aec5d24](https://github.com/expressots/expressots-cli/commit/aec5d24b2b01cea9fa8e764bfd18ea82a4ab9ecb))
- update package dependencies and enhance CLI command handling ([8fe9df5](https://github.com/expressots/expressots-cli/commit/8fe9df5ff38e4683f2cb314df0ae9e2d1133e74a))
- update scripts for build process and enhance package.json configurations ([e759366](https://github.com/expressots/expressots-cli/commit/e7593662d3803afc877c00b25dc9e19d8f6f1327))

### Bug Fixes

- add newline at end of file in infoForm function ([7255a69](https://github.com/expressots/expressots-cli/commit/7255a6958bd2366f299c9e9d384bc9d6bed51391))
- improve readability of package manager install command logic ([6461e50](https://github.com/expressots/expressots-cli/commit/6461e506c2dc3cc26657edd08f1bf2bb3a737ba2))
- restore shared dependency in package.json ([c395d05](https://github.com/expressots/expressots-cli/commit/c395d05a843b9a2a4efd43097b4b75d94a34918a))
- standardize string utility function formatting and improve readability ([a95accc](https://github.com/expressots/expressots-cli/commit/a95accc0deed1db83803b427c344d611fed9657b))
- update development command to use tsx and adjust template copy path ([97c7ee4](https://github.com/expressots/expressots-cli/commit/97c7ee4b1af90d65332372a34f7feac7fb00466a))
- update module declaration syntax in add-module-to-container utility ([4f5c54d](https://github.com/expressots/expressots-cli/commit/4f5c54dac3d6b4717820e2b8349e52abe47da931))
- upgrade semver from 7.6.2 to 7.6.3 ([da99c6a](https://github.com/expressots/expressots-cli/commit/da99c6af3473f476a80b40a06123c0acc9bf6a12))

### Code Refactoring

- remove BaseController inheritance and adjusting method signatures ([6d99bc3](https://github.com/expressots/expressots-cli/commit/6d99bc34adaf54c7e152cc34601c3db4e2480928))
- streamline package manager install command arguments and improve logic ([88e7b7c](https://github.com/expressots/expressots-cli/commit/88e7b7cde0d95f97dedc48ccff10966fb3b70d7c))
- update app container file references and improve module extraction logic ([dbb4840](https://github.com/expressots/expressots-cli/commit/dbb484099b90c435d79607bf7e5541e3446e7ffd))

## [1.12.0](https://github.com/expressots/expressots-cli/compare/1.11.1...1.12.0) (2024-08-08)

### Features

- add the script command ([158cf6e](https://github.com/expressots/expressots-cli/commit/158cf6efad1e3b262d941c802fb37893c6075849))

### Bug Fixes

- adjusts in the print warning and error msgs ([d17e583](https://github.com/expressots/expressots-cli/commit/d17e5837ce82f899bcd4a6655796527e60219f09))

## [1.11.1](https://github.com/expressots/expressots-cli/compare/1.11.0...1.11.1) (2024-08-04)

### Bug Fixes

- broken tsconfig deps ([d4fbc8b](https://github.com/expressots/expressots-cli/commit/d4fbc8b3cfce99fc084f27b2f365758302526720))

## [1.11.0](https://github.com/expressots/expressots-cli/compare/1.10.0...1.11.0) (2024-08-04)

### Features

- add command validation and better error message ([f70cf27](https://github.com/expressots/expressots-cli/commit/f70cf27c3bbfa53234c95d21a55a11c50aace7f2))

### Bug Fixes

- user outDir in tsconfig build can be changed to any name ([4abb6ab](https://github.com/expressots/expressots-cli/commit/4abb6ab19aaf284e7f976e64a2205e6217144d6c))
- validate outDir absence in build json ([1907684](https://github.com/expressots/expressots-cli/commit/1907684fee64b5c54556f2570049f5299e9a6e12))

### Code Refactoring

- remove prisma provider ([ea7af9c](https://github.com/expressots/expressots-cli/commit/ea7af9c552c7bd69548b066fc4bd7bd0e06337f0))

## [1.10.0](https://github.com/expressots/expressots-cli/compare/1.9.0...1.10.0) (2024-08-03)

### Features

- adjust ui and add dev, build, prod as individual cmd ([f505478](https://github.com/expressots/expressots-cli/commit/f50547898976030fd1979f12eedc148f8d2dff47))
- provider add(existing) and create(external) options ([afe9fa2](https://github.com/expressots/expressots-cli/commit/afe9fa20885c809ddbce69835f30be16e8c60096))

### Bug Fixes

- use stdout.write for optimal performance main menu ([9279fbf](https://github.com/expressots/expressots-cli/commit/9279fbf9feb1ec8fe2dbe4cf90e738f42ac82040))

### Code Refactoring

- snyk glob security update ([7e465b4](https://github.com/expressots/expressots-cli/commit/7e465b4169f53bcdf0f00332653428c4cdda7b1f))
- update ui command text ([5e76626](https://github.com/expressots/expressots-cli/commit/5e766263976917ab2707075090956454180c39fb))

## [1.9.0](https://github.com/expressots/expressots-cli/compare/1.8.2...1.9.0) (2024-08-01)

### Features

- improve package install performance ([b7ac564](https://github.com/expressots/expressots-cli/commit/b7ac564d4fc8adf54134c87d2f6e566e21790dae))

### Bug Fixes

- update nodejs latest version ([565a069](https://github.com/expressots/expressots-cli/commit/565a069aea5934c8b5aacce18c1a12e8bb60987b))
- update usecase to UseCase nonop template ([e690cda](https://github.com/expressots/expressots-cli/commit/e690cda45912ae1bfcb7b4b2144ef964ade89a05))
- upgrade cli-progress from 3.11.2 to 3.12.0 ([f637b88](https://github.com/expressots/expressots-cli/commit/f637b88c8e12e5e8a8dffe37ddb5d83e05650cbf))
- upgrade inquirer from 8.0.0 to 8.2.6 ([5e51ec5](https://github.com/expressots/expressots-cli/commit/5e51ec57be9313aea87e8ce6942749daba572c2d))
- upgrade yargs from 17.6.2 to 17.7.2 ([61f343f](https://github.com/expressots/expressots-cli/commit/61f343f8e3596a2373502c4729bb5a97479d23d3))

### Code Refactoring

- **createProject:** add types and remove useless projectForm args iteration ([0a8d7eb](https://github.com/expressots/expressots-cli/commit/0a8d7eb5ac211e18a08f3442fee8a7b8551e3584))
- update 'new' cmd removing unnecessary options ([6d1da80](https://github.com/expressots/expressots-cli/commit/6d1da808a5a1e98266ee83f05c1b08b3c9404952))
- update boost-ts deps ([8deb32e](https://github.com/expressots/expressots-cli/commit/8deb32ea3abee378493bfc962c5bff8446b16763))
- update cli-table3 and remove ts-node ([4bfa3bc](https://github.com/expressots/expressots-cli/commit/4bfa3bc3ff1a670e06dc95eb552978925fb4d597))

## [1.8.2](https://github.com/expressots/expressots-cli/compare/1.8.1...1.8.2) (2024-07-04)

### Code Refactoring

- remove inversify binding decorators [@provide](https://github.com/provide) ([a566490](https://github.com/expressots/expressots-cli/commit/a566490edcc2c3d1249470dd879a4884ba4b9c63))

## [1.8.1](https://github.com/expressots/expressots-cli/compare/1.8.0...1.8.1) (2024-06-12)

### Bug Fixes

- add node version restriction ([9cf3416](https://github.com/expressots/expressots-cli/commit/9cf3416a8379d35487f9224751c84c2cab8b8ae4))
- adjust engine version ([5834ab5](https://github.com/expressots/expressots-cli/commit/5834ab5c099305f436bd196a3c1967fc6bef9826))
- remove test lib cli ([1d1772b](https://github.com/expressots/expressots-cli/commit/1d1772bf9fb888e7d87875280a71bc0bfdb8b82a))
- update codecov plugin version ([a1f6ded](https://github.com/expressots/expressots-cli/commit/a1f6ded7161744be8459d7ad0e842a1b17657c6e))
- update engine on ci/cd ([8ebc317](https://github.com/expressots/expressots-cli/commit/8ebc31724bd487d1aaa148385056ba438bd63fda))

## [1.8.0](https://github.com/expressots/expressots-cli/compare/1.7.1...1.8.0) (2024-04-29)

### Features

- add code coverage ([034f078](https://github.com/expressots/expressots-cli/commit/034f078c4bc6d33193600e176f6ca25bc6b175f6))
- add external provider scaffold ([8ed033b](https://github.com/expressots/expressots-cli/commit/8ed033b3a3d64febd03b93fbca1cd571d6a46d39))
- add vitest configuration ([c1e4521](https://github.com/expressots/expressots-cli/commit/c1e45217bd098fe70fe6545997bdc18af46648e8))
- rename .env.example to .env during project creation ([94bc93d](https://github.com/expressots/expressots-cli/commit/94bc93d450887e4e3cee35b22a17b2229e26c3a2))
- update readme shields ([241b83b](https://github.com/expressots/expressots-cli/commit/241b83bc4191d8f9b8837d4a2d8ef9ccb58c7f77))

### Bug Fixes

- add coverage folder to eslint ignore pattern ([61c4df1](https://github.com/expressots/expressots-cli/commit/61c4df1cc23e4a6266c47c8c1ed1be7f06f1cdd2))
- add coverage to gitignore ([53b9cfd](https://github.com/expressots/expressots-cli/commit/53b9cfd384623e078e5fee91710514f9a3bd4b56))
- adjust package version dependencies ([067170b](https://github.com/expressots/expressots-cli/commit/067170bf2a01fb449624979b89366f2d6a0902ec))
- adjust sheild for npm & build ([416595f](https://github.com/expressots/expressots-cli/commit/416595ffe7be630d058444d994abd617b49d0db2))
- npm package installation progress message ([93f9c83](https://github.com/expressots/expressots-cli/commit/93f9c8394a65f2008c408f1fa9fd5e163100951a))
- remove codesee workflow ([afc492b](https://github.com/expressots/expressots-cli/commit/afc492b735d819a1e58c32c8f6bb78055c73532a))

### Code Refactoring

- update index help and await print ([17dda21](https://github.com/expressots/expressots-cli/commit/17dda210e7643f95a9e0903d2ae584080dd6de1b))

### Continuous Integrations

- update package dependencies, lint issues ([54f81b7](https://github.com/expressots/expressots-cli/commit/54f81b752cc5c1a22d2f1386bf9ffc78d9608902))
- update pull request workflow ([9695b00](https://github.com/expressots/expressots-cli/commit/9695b00ddb798a2cc574ded560789e1703e8a582))

## [1.7.1](https://github.com/expressots/expressots-cli/compare/1.7.0...1.7.1) (2024-04-11)

### Bug Fixes

- update nonop controller and usecase template ([1a84a3a](https://github.com/expressots/expressots-cli/commit/1a84a3a3c52df1a67077f7380a3b7c19c7ad26c9))

## [1.7.0](https://github.com/expressots/expressots-cli/compare/1.6.0...1.7.0) (2024-03-29)

### Features

- add expressotsconfig scaffoldName schematics changeable by user ([964804f](https://github.com/expressots/expressots-cli/commit/964804f05d2d234f2ab87cf02ac158a583d2d102))
- add Nested path validation ([0a105bb](https://github.com/expressots/expressots-cli/commit/0a105bb6abacc2a9b62f948df304ab34f5fb7f19))
- add path command style to opinionated services ([3dea624](https://github.com/expressots/expressots-cli/commit/3dea624160a689ee82e75d4171752c98d5506b16))
- add single and sugar path validation ([b5738e5](https://github.com/expressots/expressots-cli/commit/b5738e50cfc6d26a068bffa2dd7e9e342e4f0c76))
- fixed nested resource gen e add fn comments ([3a2c26c](https://github.com/expressots/expressots-cli/commit/3a2c26ce46b3491db41b327ba3377e422e3fd91b))
- resource list panel ([249cc73](https://github.com/expressots/expressots-cli/commit/249cc73fd5251274e2742aada1a68b4c457c4f8e))

### Bug Fixes

- adjust linter ([8ef1714](https://github.com/expressots/expressots-cli/commit/8ef1714ed6f03a5b7d7ebd960597069ab8fa05ab))

### Code Refactoring

- add controller service to module ([1b7b94a](https://github.com/expressots/expressots-cli/commit/1b7b94a04671b3c0c06ca42d3015cf00ce00da60))
- add generate module service scaffold ([f634c13](https://github.com/expressots/expressots-cli/commit/f634c132d7d2fe4ded5116ce594b75980eb320e6))
- add module to container ([c2768fb](https://github.com/expressots/expressots-cli/commit/c2768fb652c901080602650c45ebd662f17f8d2e))
- adjust form console msg on error in existing project ([44f17f1](https://github.com/expressots/expressots-cli/commit/44f17f1d053adead04ba607920499b1b5408af5b))
- adjust opinionated path module insertion ([e9b3822](https://github.com/expressots/expressots-cli/commit/e9b382235f90f118786b2a9e270a229015cf1297))
- adjust templates ([fda129f](https://github.com/expressots/expressots-cli/commit/fda129f3c931711859eae12ec245653c09f37af7))
- create nonop & op command file ([0c63f67](https://github.com/expressots/expressots-cli/commit/0c63f67a7e3da729dc6cceff40a89f6aa3adb7cf))
- redo all nonop generator resources ([249c1bd](https://github.com/expressots/expressots-cli/commit/249c1bdde2ad9187f05f85e43f25bd1b92f3c162))
- remove the cli version from info cmd ([4056a5e](https://github.com/expressots/expressots-cli/commit/4056a5e0d2e85a43ff44ce8da571c0af1acd0785))
- restructure all generate scaffold methods ([cdddaa1](https://github.com/expressots/expressots-cli/commit/cdddaa1a29466d93369d1052ae9db65e0dc8b4c8))

## [1.6.0](https://github.com/expressots/expressots-cli/compare/1.5.0...1.6.0) (2024-03-22)

### Features

- add expressots custom project command ([d85f4a5](https://github.com/expressots/expressots-cli/commit/d85f4a5600c89026ea7eac48bf52f492805f6e6e))
- add middleware scaffold ([5ffcac1](https://github.com/expressots/expressots-cli/commit/5ffcac103bf163c577c89142c2290b51277def18))
- adjust templates and module creation ([56aaea6](https://github.com/expressots/expressots-cli/commit/56aaea6fb872232bad2133b6d75bbde25441d1b1))
- cmds add for op and nonop templates ([53b450f](https://github.com/expressots/expressots-cli/commit/53b450f2b034df294744727a7c73e68a3488a42f))
- improve dev command performance and rm nonused pkgs ([ecc693d](https://github.com/expressots/expressots-cli/commit/ecc693d0b9f8425b1d95b82d0f461c5c1c4b350b))

### Bug Fixes

- **cli.ts:** fix the order of choices in the "template" option to match the order in the form ([52d783f](https://github.com/expressots/expressots-cli/commit/52d783f9640cc9ef4ec18dc769297c34e040d9d5))

### Code Refactoring

- adjust op and nop templates, proj confirm msg ([d2bbc2e](https://github.com/expressots/expressots-cli/commit/d2bbc2e8fcfeebcb064d8c2278bfa1ad02464cc4))
- adjust sponsor message spacing ([a1ff88d](https://github.com/expressots/expressots-cli/commit/a1ff88df86940f3a63baca9c11a5fb83a89a46a8))
- improve new cmd cli performance ([1782206](https://github.com/expressots/expressots-cli/commit/1782206b3991269598a071c18dd8b406946d0755))

## [1.5.0](https://github.com/expressots/expressots-cli/compare/1.4.0...1.5.0) (2023-10-21)

### Features

- add base repository and interface from prisma provider template ([d643830](https://github.com/expressots/expressots-cli/commit/d643830216d5d88196b70dbe2e4e2df19c9d1e39))
- add base repository and interface from prisma provider template ([a42c9bb](https://github.com/expressots/expressots-cli/commit/a42c9bb5a2c1cadee064b9f4ede853caf72f4800))
- add base repository templatess ([3390346](https://github.com/expressots/expressots-cli/commit/339034618046ff43af1b585c6fcb26cba13ae3a1))
- add base repository templatess ([bc42738](https://github.com/expressots/expressots-cli/commit/bc42738ca9f0f40505ec42ed970f13f88dcd48e9))
- add better log messages during installation ([8d1766e](https://github.com/expressots/expressots-cli/commit/8d1766e44abd8f30eb83bd40f4c45cf791e4741e))
- add prisma provider configuration expressots.config file ([0b656f3](https://github.com/expressots/expressots-cli/commit/0b656f3bd7fa4966929d71248d45b8928f3ff608))
- add prisma provider configuration expressots.config file ([674f7df](https://github.com/expressots/expressots-cli/commit/674f7dfe69d867cbb4f86dbd1e25a0c8a246ec7e))
- add process to install database driver when opt-in ([80e848e](https://github.com/expressots/expressots-cli/commit/80e848e17f838f20500ab211d8e68f871d4462cd))
- add process to install database driver when opt-in ([ebe6fed](https://github.com/expressots/expressots-cli/commit/ebe6fed0b7dbff2297eee5087e144b4f31152c59))
- add script pck.json codegen ([7ffd673](https://github.com/expressots/expressots-cli/commit/7ffd673407be59c5e824a0c5df3c1a9adb15940e))
- change base repository and interface to fix DI and typescript errors ([96fb098](https://github.com/expressots/expressots-cli/commit/96fb098640c0ce0290462359489256b04cab3341))
- change base repository and interface to fix DI and typescript errors ([475e6b2](https://github.com/expressots/expressots-cli/commit/475e6b20e5e762fbead4c83bc14f628dea3c1129))

### Bug Fixes

- add new text for CLI add command ([83eef1c](https://github.com/expressots/expressots-cli/commit/83eef1ccf93f8a09280a2dd6711fc00145d136bf))
- add new text for CLI add command ([68e7b1b](https://github.com/expressots/expressots-cli/commit/68e7b1b25b0158e5abfc8d2be23e28bce8dc7572))
- add prisma provider download cmd ([0093412](https://github.com/expressots/expressots-cli/commit/0093412f9b2d746c7e5e2779cbd222bf694cd10c))
- add prisma question to override install ([54933ca](https://github.com/expressots/expressots-cli/commit/54933caf5b9774ed7c5409506cebdd087922c820))
- base repository template prisma dependency ([8943e6a](https://github.com/expressots/expressots-cli/commit/8943e6a9b4d4af8098907c69272b7404fadf315d))
- CLI documentation link ([62f403b](https://github.com/expressots/expressots-cli/commit/62f403b493b7a101151978082e913237e07c89ed))
- copy prisma base repository templates ([9277285](https://github.com/expressots/expressots-cli/commit/927728535835a3f380310f97f042384d80027ce4))
- linter fix ([5cf14fa](https://github.com/expressots/expressots-cli/commit/5cf14fa1f3a36670fc25fcf26db0fe9ffcc91682))
- replace providers object when it already exists in expressots config file ([eea0c6f](https://github.com/expressots/expressots-cli/commit/eea0c6fe7738dd6e6d767214bfbd570b2ff6129f))
- replace providers object when it already exists in expressots config file ([2e3b425](https://github.com/expressots/expressots-cli/commit/2e3b425409190680722fb32f6717731e4edf0752))
- using yarn and pnpm to install dependencies ([08cc02d](https://github.com/expressots/expressots-cli/commit/08cc02d11a3704b74d8530bdbd6bb2f74813f01c))
- using yarn and pnpm to install dependencies ([ccff34d](https://github.com/expressots/expressots-cli/commit/ccff34d3f7d33a903c41aadc586e7de025b3e942))

## [1.4.0](https://github.com/expressots/expressots-cli/compare/1.3.4...1.4.0) (2023-09-27)

### Features

- add bun as package manager ([9a6593e](https://github.com/expressots/expressots-cli/commit/9a6593e6bf000e5bd05bfe722dfae44177bc02fd))
- add codeql & dependabot ([94f31d1](https://github.com/expressots/expressots-cli/commit/94f31d14b9bdc593774bef86f4346d4ed24628bb))
- add module scaffold ([6491ffb](https://github.com/expressots/expressots-cli/commit/6491ffbf6ab1f96edf41d5e80cf2642dbcc58569))
- vite test env ([9a2c908](https://github.com/expressots/expressots-cli/commit/9a2c908f8fe405750d3f9cc55f21f15ba53fe4f2))

### Bug Fixes

- add linter and format ([bcaed48](https://github.com/expressots/expressots-cli/commit/bcaed484929a641f1863d46b5e38fc7793400f4e))
- howto doc ([2e4ae5a](https://github.com/expressots/expressots-cli/commit/2e4ae5a93e608556923068ca588f49767a7e3f7a))
- show bun option only on linux ([2e665e3](https://github.com/expressots/expressots-cli/commit/2e665e30634172b5cc7d9ceeae5fd9398e687adc))

## [1.3.4](https://github.com/expressots/expressots-cli/compare/1.3.3...1.3.4) (2023-09-17)

### Bug Fixes

- update dependency ([0769477](https://github.com/expressots/expressots-cli/commit/07694777736b05a3c2045eb10b04092ff14bb761))
- v2 updates on scaffold resources ([7335c3a](https://github.com/expressots/expressots-cli/commit/7335c3a308dc52aa1be67fb34b1fe60d05bd2adb))
