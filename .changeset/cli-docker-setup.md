---
"@expressots/cli": patch
---

The `docker-setup.js` of a project with local packages (`file:`) works in an ES module project, and with a package that is a folder. It failed in both.

- A folder is packed with `npm pack`, with its built files also where git ignores them, and without `node_modules` and `.env` files.
- `expressots dev -c -b` and `container-dev start -c -b` run it before every build, so a changed local package is in the image. It ran only once.
- `docker-compose.development.yml` no longer has a volume for `/app/node_modules`. Compose kept it for the new container, so a rebuild still ran the old packages. A project that has the line keeps it: remove `- /app/node_modules`; a start with `-b` says so.
- The Dockerfile copies all of `.docker-deps`, so it stays right when a package gets another version.

A project that has the script already keeps it: delete `docker-setup.js` and the Dockerfile, then run `expressots containerize` to get the new ones.
