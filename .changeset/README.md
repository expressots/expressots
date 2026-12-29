# Changesets

Release notes live here. Run `pnpm changeset` to record a change; see https://github.com/changesets/changesets for details.

`@expressots/auth` is not on npm yet, so no changeset here names it: its release notes and the steps to publish it are in [`packages/auth/FIRST-RELEASE.md`](../packages/auth/FIRST-RELEASE.md).

## Releasing (maintainers)

`scripts/release` does the whole release and asks before it publishes. Its first lines say what will happen: the version, the npm dist-tag, where the templates go, and whether GitHub calls the release latest. It finds that out from the version and npm's `latest`:

| Version                | npm dist-tag | expressots/templates    | GitHub release |
| ---------------------- | ------------ | ----------------------- | -------------- |
| the newest             | `latest`     | `main` and tag `vX.Y.Z` | latest         |
| older than `latest`    | `latest-4`   | `4.x` and tag `vX.Y.Z`  | not latest     |
| candidate `X.Y.Z-rc.N` | `next`       | only tag `vX.Y.Z-rc.N`  | pre-release    |

The 4 is the major version. A dist-tag `v4` is not possible: npm refuses tags that read as a version range.

The order, after the checks and your yes:

1. The tag `vX.Y.Z` in `expressots/templates`. `expressots new` downloads the tag of its own version, so it has to be there before the CLI is.
2. The packages on npm, and a wait until npm serves them.
3. The branch of `expressots/templates`, which people see at once, and its GitHub release.
4. The tags and the GitHub release here.

A run that stops after step 1 leaves a templates tag that nobody uses yet. The next run goes on when the tag has the content of `templates/` here, and stops when it has not. The script never moves or deletes a pushed tag.

- **See the plan and the checks, change nothing:** `pnpm release:report`, for a candidate `pnpm release --candidate --report-only`.
- **Candidate:** `pnpm release --candidate` on `main`. For the first one of a new major, answer `major` to the question about the size; for the next ones press Enter.
- **Final version:** `pnpm release` on `main`. After `5.0.0-rc.2` it proposes `5.0.0`.
- **Maintenance:** `pnpm release` on `4.x`. It proposes a patch, whatever the commits say; a bigger step has to be typed.
- **It stopped half way:** `pnpm release --publish-only`, on the same commit. It does what is missing, with the same tags.

Between the first candidate and the final version, leave `.changeset/pre.json` and the changesets alone, also those that a candidate has used and moved to `.changeset/pre/`: the changelog of the final version is made from them. Add new changesets as always. Do not run `changeset pre` yourself.

### The conditions of a new major version

`pnpm release` refuses 5.0.0, before it bumps or publishes anything, until [`docs/release-conditions.json`](../docs/release-conditions.json) proves its speed, tokens, security and AI awareness, and `pnpm audit` finds nothing. `pnpm release:report` and `--candidate` show the same list and stop nothing. Other versions are not asked.

- **`result`** has `against` (what it was measured against), `evidence` (a public link or a file here), `date` and `commit` (whose packages were measured), and:
  - speed: `unit` (`requests/s` or `µs/request`), `noisePercent`, and `measurements` with a row for each `node` (22, 24, 26) and `route` (`plain`, `guarded`): `expressots`, `hono`, `express`, `nestjs`, `fastify`, `baseline` (commit dfd805ef5);
  - tokens: `numbers` with `expressots`, `express`, `hono`, `nestjs`;
  - security and AI: `"outcome": "passed"`. Write nothing else about security here.
- **`accepted`**: a miss of speed or tokens that the maintainer accepts, as `goal` (the framework, or `baseline`), `upToPercent`, `date`, `reason`.
- **`lookedAt`**, in the result: the source changed after `commit`, and somebody saw that it does not matter for this condition: `commit` (the newest one looked at), `date`, `reason`. A later change needs a new entry, or a new result. The script prints the `git diff` to look at.
