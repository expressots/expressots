---
"@expressots/cli": patch
---

`expressots container-dev start -c` runs the `docker-setup.js` of a project with local packages as `dev -c` does: before the first build and with every `-b`. It never did, so its image had an old copy of them, or none.

- Both also run it when an image is missing, as after `docker image rm`. Compose builds then, with or without `-b`.
- `docker-setup.js` no longer packs what git ignores in a package's folder, such as logs and local keys. Built files stay when `main`, `exports`, `bin` or `types` of its `package.json` name one of them, and so does all that `files` lists. The script names what it left out.
- `expressots dev` finds `tsx` in the `node_modules` of the project or of its workspace. A globally installed CLI failed with `spawn tsx ENOENT`. When `tsx` is missing, the message has the command that installs it.

A project that has a `docker-setup.js` keeps it: delete it and run `expressots containerize` to get the new one.
