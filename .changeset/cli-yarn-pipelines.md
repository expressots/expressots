---
"@expressots/cli": patch
---

The pipelines and images of `expressots cicd` and `expressots containerize` run through for a project with Yarn, and CircleCI reaches the Kubernetes cluster that it deploys to.

- **Yarn 2 and later:** on every platform, each job enables Corepack before it calls Yarn, and installs Corepack first on Node 25 and later. The install stopped, as the images have Yarn 1. A project with `yarnPath` in `.yarnrc.yml` runs that Yarn, without Corepack. The install is `yarn install --immutable`.
- **Which Yarn:** the version in `packageManager` decides, and not only whether there is a `.yarnrc.yml`.
- **Audit** of `containerize`'s pipelines: `yarn npm audit --all --recursive --severity` for Yarn 2 and later, which stopped at `--audit-level`, and `yarn audit --level` for Yarn 1, which ignored it.
- **Audit with Yarn 2 and later**, in both commands: covers the dependencies of dependencies and every workspace. `cicd` checked only the direct ones of the root, and passed for a weakness below them.
- **Image** with Yarn 2 and later: it builds without a `.yarn` folder in the repository, and on Node 25.
- **CircleCI and Kubernetes:** the deployment takes the kubeconfig, in base64, from `KUBE_CONFIG`, an environment variable of the project. It had no access to a cluster. Without the variable the job stops and names it.

Files that were generated earlier stay as they are until the command runs again with `--force`.
