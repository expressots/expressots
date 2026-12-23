---
"@expressots/cli": patch
---

`expressots dev -c -b` rebuilds the containers and starts them. Until now it gave Docker Compose `--build` before `up`, which Compose refused with `unknown flag: --build`.

- `docker-compose` runs only where `docker compose` is not there, no longer after any failure of it.
- `expressots dev -c -d` exits with 1 when the containers do not start. It printed "Containers started in background" and exited with 0.
- Where there is neither `docker compose` nor `docker-compose`, it says what to install.
- It exits with 1 when Docker is not running, or when the compose file is missing and cannot be generated, or when `docker-setup.js` fails.
- Its hints name `expressots container-dev stop` and `logs`, which also work where there is no `docker-compose`.
