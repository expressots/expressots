---
"@expressots/core": patch
---

`createTestApp()` says what its options do. No test has to change.

- `skipModules` and `enableLogging` are deprecated. They never had an effect, and setting one now logs a warning, once (EXP4015). To keep a dependency out of a test, replace its provider with `mockProviders`. To log requests in tests, call `this.Middleware.logger({ disableInTest: false })` in the application, or use `requestLog()` in v5.
- `{ shutdown: true }` for an application without `stop()` is refused with EXP4015, which names the application, the reason and the fix. It was an `Error` without a code, and Jest could not print it: `AppExpress` holds back all output until it listens. A start that fails before that now gives the output back.
- The comments of the testing types say what happens. Among them: `attach()` sends no file, `createTestDatabase()` is in memory whatever its `type`, and `expectBody()` compares an object by the properties you give.
