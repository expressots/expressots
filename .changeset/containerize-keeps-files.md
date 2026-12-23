---
"@expressots/cli": minor
---

`expressots containerize` replaces no file unless you add `--force`. It wrote every file again, so changes in a `Dockerfile`, a compose file, a Kubernetes file or a pipeline of `--include-ci` were lost.

**If you run it again on purpose, to get new files, add `--force`.** Without it the command creates what is missing, keeps the rest, lists both and exits with 0.

- `--env development` writes the development files alone, no longer the production `Dockerfile` and `docker-compose.yml`. With `kubernetes` or `--include-ci` the `Dockerfile` still comes with them. For both environments, use `--env all`.
- In `package.json`, a `docker:setup`, `docker:build` or `docker:run` script that exists with another command stays, and the file keeps its indentation. `docker:build` and `docker:run` are added only where there is a `Dockerfile`.
- It says when a kept file and a new one, such as a Dockerfile and its compose file, may not fit.
- `expressots container-dev` names the command that creates the compose file it misses.
