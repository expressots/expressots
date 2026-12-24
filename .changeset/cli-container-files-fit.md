---
"@expressots/cli": patch
---

The files of `expressots containerize` work together, and its presets do what their names say.

- With `staging`, the Compose file and the pipelines build `Dockerfile.staging`, the one that is written. They named `Dockerfile`, which was not there.
- The presets `minimal`, `secure`, `fast-startup` and `multi-arch` wrote the standard Dockerfile. Now `minimal` leaves out npm, type declarations and source maps; `secure` has no npm and files the app cannot change, and Compose and Kubernetes give it a read-only filesystem without capabilities; `fast-startup` has the dependencies compiled in the image, with Node 22 or later; `multi-arch` builds for ARM64 and x86_64 with `docker buildx`, and in the GitHub pipeline.
- `--include-security-scans=false` leaves the scans out of every pipeline. On GitHub it had no effect with the default strategy. `--ci-strategy basic` has none either, as with `cicd`.
