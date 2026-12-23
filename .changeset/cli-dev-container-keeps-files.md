---
"@expressots/cli": patch
---

`expressots dev -c` replaces no file. When `Dockerfile.development` or `docker-compose.development.yml` was missing, it wrote every Docker file again, so an edited `Dockerfile`, `docker-compose.yml` or `.dockerignore` was lost.

It now creates only the development files that are missing, no production file, and lists which it created and which it kept. In a project with local packages it no longer adds scripts to `package.json`.
