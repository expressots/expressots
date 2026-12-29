---
"@expressots/cli": minor
---

The pipelines of `expressots cicd` and `expressots containerize` install from a private registry in every job, not only in the build of the image: lint, test, audit, build and end-to-end, on GitHub Actions, GitLab, CircleCI, Jenkins, Azure DevOps and Bitbucket, with npm, pnpm, Yarn and Bun. On GitHub, Jenkins and Azure DevOps only the steps that need the token get it; the others give it to every job by themselves. When it is in the settings file itself, a step writes that file from the secret `NPMRC`, readable by its user alone, and removes it after the install. A file of the checkout stays as it is.

A project without a token gets the same pipelines as before. For one with a token, run `expressots cicd --force` or `expressots containerize --force` to write them again.
