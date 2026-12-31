---
"@expressots/cli": patch
---

Repairs of `llms`, `migrate`, `cicd` and `costs`.

- **`expressots llms`** says on stderr what is wrong with an `expressots.config.ts` that names v5 and cannot be read. It printed the installed package's file without a word, which may be v4's. That file is still printed on stdout.
- **`expressots migrate`** names one version of Railway's CLI, the one that the pipelines install, and numbers its steps without a gap. `--dry-run` calls the checklist by its name, `MIGRATION_CHECKLIST.md`.
- **The CircleCI pipeline** uploads the coverage with Codecov's CLI, at a fixed version and with its SHA-256 checked, in place of the npm package `codecov`, which is deprecated. It still needs `CODECOV_TOKEN`, and a failed upload still does not stop the pipeline. An existing pipeline changes when you write it again: `expressots cicd generate --platform circleci --force`.
- **`expressots costs optimize -p heroku`** advises a move only when the prices in use have a cheaper provider for your resources, and names that provider and the amount. It promised 40-60% with Railway, Render or Fly.io, whatever the prices.
- **`expressots costs`** has the built-in prices of Fly.io, Railway, Cloud Run and Azure Container Apps per hour, as it calculates with them. They were for other units of time, so the estimates were too low. One vCPU with 1 GB and 10 GB of storage for a month:

  | Provider             | Before | Now    |
  | -------------------- | ------ | ------ |
  | Fly.io               | $1.51  | $8.20  |
  | Railway              | $7.67  | $32.48 |
  | Cloud Run            | $20.08 | $69.69 |
  | Azure Container Apps | $20.44 | $70.98 |

  The estimate of Railway also counts the CPU and every instance, and takes the plan's $5 for the first $5 of usage.
