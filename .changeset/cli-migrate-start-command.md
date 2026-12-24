---
"@expressots/cli": patch
---

The Railway and Render files of `expressots migrate` start the application with a command that the project has. They named `npm run start`, and no project of `expressots new` has a `start` script.

- The `web` process of a `Procfile` wins when the project moves from Heroku, then a `start` script of `package.json`. Without either, the command is `node` with the compiled entry point, which the `Dockerfile` starts too: `node dist/src/main.js` in a v4 project, `node dist/main.js` in a v5 preview one.
- The build command of `render.yaml` installs the development dependencies too. Render builds with `NODE_ENV=production`, where npm and Yarn 1 left out the compiler. Without a lockfile it is `npm install`, as `npm ci` fails there.
- The entry point is also right, in the `Dockerfile` too, when `outDir` or `rootDir` is in a tsconfig that `tsconfig.build.json` extends.

Files that were generated earlier stay as they are until the command runs again with `--force`.
