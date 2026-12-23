---
"@expressots/cli": patch
---

`expressots container-dev attach`, `shell`, `logs` and `start -c`, and `expressots dev -c`, exit with the code Docker Compose exits with. Until now they exited with 0 when Compose failed, so a script went on.

- A stop with Ctrl+C is no failure and exits with 0. The command now waits until Compose has stopped the containers.
- Where another signal ends Compose, the exit code is 128 plus its number, as in a shell: 137 for SIGKILL.
- `container-dev shell` also exits with the code of the shell in the container, which Compose passes on.
- Every action of `container-dev` exits with 1 when the compose file is missing, and names the command that writes one. `start -c` exits with 1 when Docker is not running.
