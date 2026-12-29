---
"@expressots/cli": patch
---

The images of `expressots containerize` leave out every `.npmrc`, `.yarnrc`, `.yarnrc.yml` and `bunfig.toml`, in each folder and of each package manager, but for the root's file that the install reads. That one stays out too when it has a token in plain text, also in a comment: the build gets it as a secret. With Yarn 2 and later, which needs its file for every command, `containerize` stops and says what to change. `docker-setup.js` packs a local package without these files.

Files that exist stay as they are: run `expressots containerize --force` to write them again. An image that was built before may have a token in it, so replace a token that was in one of these files.
