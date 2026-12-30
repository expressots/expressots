---
"@expressots/cli": patch
---

`expressots containerize` writes smaller images, with less in them:

- No image has an env file. In development, the compose file gives the application the files that `bootstrap()` reads.
- `.dockerignore` leaves out `.pnpmrc` too, and the command says when a Dockerfile that it keeps names a registry token as `ARG` or `ENV`.
- With npm and Yarn 1, the production image of a project with Studio leaves out Studio's agent.
- A project without a lock file gets an install that works without one, for the package manager that `packageManager` in `package.json` names.
- The compose file of production and staging has `stop_grace_period: 15s`, so that the application can finish its shutdown.
- The files for Kubernetes, and the output, name the variables that the application requires.

Run `expressots containerize --force` to write the files of a project again.
