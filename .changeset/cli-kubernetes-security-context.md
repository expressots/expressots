---
"@expressots/cli": patch
---

The Deployment that `containerize kubernetes` writes has a `securityContext` with every preset, not with `secure` alone: the app runs as the user of the generated image, by its number, without capabilities, without a way to gain rights, and with the seccomp profile `RuntimeDefault`. The image of `dev` runs as root, so its Deployment names no user. `migrate` from Docker Compose to Kubernetes does the same. Where the Dockerfile is not from the CLI, a comment says what to add.
