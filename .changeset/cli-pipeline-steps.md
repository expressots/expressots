---
"@expressots/cli": patch
---

The pipelines of `expressots cicd` and `expressots containerize --include-ci` run the scripts that the project has, and a step that fails is seen.

- **Lint:** the job is written only when there is a `lint` script. A v5 project has none, so its pipeline stopped before the tests. The command says how to get the job.
- **Format** (`containerize`, GitHub): the step runs the project's script that checks the format, or `prettier --check` when Prettier is installed. It could not fail, and is left out when the project has neither.
- **Coverage:** the step runs `coverage`, `test:coverage` or `test:cov`, else the `test` script with `--coverage` when that ends in Jest or Vitest. It fails when the tests do, gets the variables that the tests need, and does not run the same tests twice. With pnpm it found no tests.
- **Image scan** (GitHub, and Azure with `cicd`): it reads the image that the run pushed, no longer `latest`, before a deployment. A critical weakness that a newer version fixes stops the pipeline; the npm of the base image, which the application does not run, is only listed, as are high ones.
- Dependency audits, scans and uploads of reports still do not stop the pipeline, and a comment in the file says so.
- Both commands say when there is no lockfile, or when `.gitignore` lists it.
- `containerize` says that the end-to-end job does not run for a pull request.

Files that were generated earlier stay as they are until the command runs again with `--force`.
