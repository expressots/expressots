---
"@expressots/cli": patch
---

`expressots containerize` writes `Dockerfile.development.dockerignore` beside a new `Dockerfile.development`, for an application whose `bootstrap()` has `envFileConfig` with `files` that development does not read. With it the image of development has the env files that development reads, `.env`, `.env.local` and that of development, and not those that `files` names for other environments. A command that runs in that container with another `NODE_ENV`, such as tests that read `.env.test`, no longer finds its file there: give it the variables in the compose file, or remove the line. `.dockerignore` and the other images are as before.

Files that exist stay as they are, so a project that has a `Dockerfile.development` gets the new file with `--force`, which writes the others again too. BuildKit reads the new file in place of `.dockerignore` and it has a copy of that file: a line that you add to one belongs in both.
