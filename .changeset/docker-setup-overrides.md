---
"@expressots/cli": patch
---

`docker-setup.js`, which `expressots containerize` writes, also copies the packages that `overrides`, `resolutions`, or the `overrides` of `pnpm-workspace.yaml` take from a `file:` address. They kept a path of your machine, so `docker build` failed. Write the script again with `expressots containerize docker --force`.
