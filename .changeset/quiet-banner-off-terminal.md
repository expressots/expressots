---
"@expressots/core": minor
"@expressots/adapter-express": patch
---

Print the full startup banner only for a person at a terminal.

- The default banner style in development is now `full` only when standard
  output is a TTY and `NODE_ENV` is not `test`. Otherwise it is `compact`:
  four log lines, about 0.7 KB, where the full banner was about 3.4 KB. This
  is what a CI job, a log file or a coding agent running the app now gets.
  An explicit `style` passed to `setBanner()` still wins.
- An application started without `bootstrap()`, such as one under
  `createTestApp`, is now named by `NODE_ENV` in its startup output. A test
  run reads `Environment: test`; it used to read `development`. Only the
  printed label changes: `isDevelopment()` and Express's `env` setting are as
  before.

New export: `isInteractiveTerminal()`. `getDefaultBannerConfig()` and
`resolveBannerConfig()` take an optional `interactive` argument.
