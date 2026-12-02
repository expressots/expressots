---
"@expressots/cli": minor
"@expressots/core": minor
"@expressots/adapter-express": minor
---

`expressots check` tells you whether the application would start, without starting it.

It runs the project's entry point the way `expressots dev` does, as a check
run: the framework builds the container, runs the application's configuration
and resolves every controller with its dependencies, then exits before it
would listen. A wiring mistake is reported as the error a real start would
raise, with its code and fix (`EXP1001`, `EXP1002`).

- No port is opened and nothing is stopped, so it is safe next to a running
  dev server and usable in CI.
- Exit status `0` when the check passes, `1` when it does not.
- `expressots check --json` prints one JSON object: the counts of controllers,
  routes and providers on success, or the error with its code, requester,
  dependency chain and fix.
- `--timeout <seconds>` (default 60) stops an application that never finishes
  starting.

Without the CLI, the same run is `EXPRESSOTS_CHECK=1` in front of the command
that starts the application, e.g. `EXPRESSOTS_CHECK=1 node dist/main.js`.
`EXPRESSOTS_CHECK_RESULT=<file>` also writes the outcome to a file as JSON.

It finds what starting finds. The application's own startup code runs, so a
provider that connects to a database in its constructor still connects.
`postServerInitialization()` is not called, and Studio is not started.

`@expressots/core` exports `isCheckRun()`, `reportCheckResult()` and
`describeCheckFailure()` for adapters.
