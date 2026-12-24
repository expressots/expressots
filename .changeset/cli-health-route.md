---
"@expressots/cli": patch
---

The health checks that `expressots containerize`, `migrate` and `profile optimize` write ask for the project's own health route. They asked for `/health`, and an application with a global prefix, as a new v4 or v5 preview project has, answers at `/api/health`: its container was marked unhealthy, or got no traffic.

- The route and the prefix are read from the source of v4, micro and v5 preview projects. Nothing of the project runs.
- When there is no health route, when it has guards, or when its prefix is worked out at run time, no path is asked: the check only sees whether the port is open. The command says so, and why.
- The image starts the `entryPoint` and `sourceRoot` of `expressots.config.ts`. The image of a micro project looked for `main.js` and stopped at once.

A file that exists is kept. To get the new check, run the command again with `--force`, or change the path by hand.
