---
"@expressots/cli": patch
---

The GitLab, CircleCI and Bitbucket pipelines of `expressots cicd` and `containerize --include-ci` name the images of others by a version and its digest. Trivy and kubectl ran whatever `latest` was that day.

- kubectl runs in `alpine/kubectl:1.37.4`, for clusters of 1.36 to 1.38. `bitnami/kubectl` is published as `latest` alone now.
- Trivy runs in `aquasec/trivy:0.77.0`. The Bitbucket pipe `aquasecurity/trivy-pipe` is no longer published, so that step runs the image. The GitLab job of `containerize` starts it with a shell, without which it failed.
- CircleCI gets a tag that its image has: `cimg/node:20` was never published, and is `cimg/node:20.20` now.
- The Railway job for GitLab uses the project's Node version, no longer Node 20. `docker:latest` and `alpine:latest` are `docker:29` and `alpine:3`.

A pipeline that was generated earlier stays as it is until the command runs again with `--force`.
