---
"@expressots/cli": patch
---

The end-to-end jobs of `expressots cicd` and `expressots containerize --include-ci` run in the projects that they are written for. They ran the scripts `start` and `test:e2e`, which no project of `expressots new` has.

- A project without a `test:e2e` script gets no such job, and the command says how to get it.
- The application starts as `expressots migrate` starts it: with the `start` script, or `node` and the compiled entry point.
- The job asks the health route until the application answers, for a minute at most, instead of waiting ten seconds. What the application wrote is shown at the end.
- The variables that the application requires come from the secrets of the platform. The job names one that has no value, and the command lists them.
- GitLab's PostgreSQL has the password that it does not start without, and is there only when the project uses PostgreSQL.
- The GitHub pipeline of `containerize` tests the image that it just pushed. It ran a Compose file that nothing wrote, and passed when the tests failed.

CircleCI's jobs ask for the `default` version of Docker, in place of 20.10.24, which CircleCI has deprecated.

The `railway.json` that `expressots migrate` makes from a Compose file names no start command: the image starts itself, and the `minimal` and `secure` images have no npm.

Files that were generated earlier stay as they are until the command runs again with `--force`.
