---
"@expressots/cli": minor
---

The images of `expressots containerize` install from a private registry, with npm, pnpm, Yarn and Bun, and in every preset. Each install has the settings of `.npmrc`, `.yarnrc`, `.yarnrc.yml` or `bunfig.toml`, the first one included. A token, as a variable such as `${NPM_TOKEN}` or in the file itself, comes to the build as a secret, and no layer or history of the image has it. The Dockerfile, the next steps, the compose files and the pipelines of `containerize` and `cicd` name the secret, and a build without it says what to set. A variable that the file marks as optional, such as `${NPM_TOKEN:-}` with Yarn 2 and later or `${NPM_TOKEN?}` with npm 11, is passed when it is set, and nothing stops without it. With Yarn 2 and later the token has to be a variable.

A project without a token builds as before, with `docker build .`. For one with a token, run `expressots containerize --force` to write its files again.
