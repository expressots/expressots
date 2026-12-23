---
"@expressots/cli": patch
---

`expressots dev -c` runs the `docker-setup.js` of a project with local packages (`file:` or `link:`) before the first build. It waited for `package.docker.json`, which that script creates, so the first start failed until you ran the script by hand.

It runs no `docker-setup.js` that is a link out of the project's folder, and none in a project without local packages.
