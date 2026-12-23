---
"@expressots/cli": patch
---

`expressots container-dev` works in a folder with a space, or any other character a shell reads, in its path: Docker Compose gets its arguments as a list, with no shell. So does `expressots profile image` with its image name.

- `docker-compose` runs only where `docker compose` is not there. Until now it also ran after a `docker compose` command that had failed, so the failure showed twice.
- `attach`, `shell`, `logs` and `start` in the foreground now fall back to `docker-compose` too. Where there is neither, they exit with 1 and say what to install.
