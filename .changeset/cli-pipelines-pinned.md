---
"@expressots/cli": patch
---

The GitHub pipelines of `expressots cicd` and `containerize --include-ci` name each action by the commit of a released version, with the version beside it. Trivy, Snyk, flyctl and Dependency-Check ran whatever was on their main branch that day, with the secrets of the project. GitHub's own `actions/*` stay at a major version.

- `expressots cicd validate` finds the file that `containerize --include-ci` writes for GitHub, `cd-docker.yml`, and looks in `--output-dir` when it is given.

A pipeline that exists is kept: run the command again with `--force` to get the pinned one.
