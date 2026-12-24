---
"@expressots/cli": patch
---

The images and pipelines of `expressots containerize` and `expressots cicd` use Node 24, and every platform scans the image that it pushed and deploys that same image.

- **Node version:** 24, also for `engines.node` such as `>=20.19.0`. A project that rules 24 out, with `20.x` or `>=20 <23`, keeps its own. `cicd --node-version` still wins.
- **Image:** no preset for production has npm, Yarn or Corepack in the final image, as the app starts with `node`. `docker run <image> npm run …` no longer works.
- **Scan** (GitLab, CircleCI, Jenkins, Bitbucket, and Azure with `containerize`, as on GitHub): the pipeline lists high and critical weaknesses of the pushed image, and stops before a deployment for a critical one that a newer version fixes. The npm of the base image is no longer left out.
- **Deployment:** Kubernetes and Cloud Run get the image that the run pushed. Railway, Fly.io, Render and Amazon ECS build or choose their own, and a comment in the file says so.
- **pnpm:** every platform installs it before its first use, and the image has the same one: the version that `packageManager` names, or one that reads the lockfile. The image took the latest, which stops for a dependency with a build script that nobody approved.
- **Node 25 and later:** the image installs pnpm with npm, as these versions have no Corepack. Yarn comes the same way, which Node 26 does not have.
- **Audit:** the job of GitLab's `security-focused` installs pnpm or bun first. It failed with `pnpm: not found`, and the pipeline went on. Yarn Classic runs `yarn audit`, as it knows no `yarn npm audit`.
- GitLab with the strategy `basic` has no stage without a job.
- A line of `.gitignore` that is no valid pattern, such as `foo[`, no longer stops `cicd` and `containerize`.

Files that were generated earlier stay as they are until the command runs again with `--force`. New ones use Node 24.
