---
"@expressots/core": minor
---

`createTestApp()` from `@expressots/core/testing` also takes a v5 application, made by `createApp()` from `@expressots/core/next`. A test written for v4 changes `createTestApp(App)` to `createTestApp(app)`; its requests, assertions, `mockProviders`, `env`, `snapshotRequest()` and `loadTest()` stay.

- `autoCleanup` is off for a v5 application unless you pass `true`, so `createTestApp(app)` works inside `beforeAll`, where Jest accepts no further hook: call `cleanup()` in `afterAll`. For v4 it stays on.
- Requests are answered in process, with no port: about 67 µs each, against 258 µs over a socket.
- Each call makes the application again from its modules and starts it, so tests do not share state, and an application that failed to start in one test starts in the next. `cleanup()` waits for `waitUntil()` work, then runs `shutdown()`.
- Where v5 answers differently, so does the test: a `@POST` answers 200 unless its route names a `status` (v4: 201), and every error is a problem document.
- What a v5 application does not have (an HTTP server, `overrideProvider()` after the start) throws `EXP4007`, which says what to use instead.

The testing entry does not load the v5 API, and the v5 API does not load the testing entry. A request timeout is now reported as `Request timed out after …` under Jest too, for v4 and v5.
