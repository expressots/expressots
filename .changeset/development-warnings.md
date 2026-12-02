---
"@expressots/core": minor
"@expressots/adapter-express": minor
---

Development warnings for three cases where a request is served and the framework does less than the source says.

Each prints once, names the handler where it applies, says why and what to
change, and carries a code:

- `EXP2001`: a handler takes `@body()` and gets `undefined` although the
  request carried a body, because no body parser handled it. The handler used
  to fail later with an unrelated `TypeError`.
- `EXP3001`: validation is on, but the build emitted no decorator metadata
  (tsx, esbuild), so the class of a handler's `@body()` is unknown and its
  rules are not applied. The same source built with `tsc` rejects the body.
  `@validatedBody(YourDto)` works in both.
- `EXP3002`: validation is on, but class-validator or class-transformer could
  not be loaded, so values are accepted unchecked.

The warnings are off in production (`NODE_ENV=production`), and
`EXPRESSOTS_DEV_WARNINGS=off` turns them off anywhere. Nothing else changes:
the same requests are accepted and rejected as before.

`@expressots/core` exports `devWarning()` and `devWarningsEnabled()` for
packages that build on the framework.
