---
"@expressots/core": patch
"@expressots/adapter-express": patch
---

A v4 start that fails early no longer ends without a word. When a field initializer, the constructor or `globalConfiguration()` of the application threw, and the caller of `bootstrap()` caught the rejection and ended the process, it ended with status 1 and no output at all, not even what the caller printed: output is held back during a start, so that the banner comes first, and a start that failed that early never let it go. `bootstrap()` now prints what was held back, in order, and then the error, whatever the caller does with it. The console works normally again afterwards, also for an application that catches the error and goes on.

The same holds without `bootstrap()`, for `new App()` with `listen()` or `getRequestListener()`, and when the application itself calls `process.exit()` during its start: what was held back is printed at the latest when the process ends. A callback given to `process.stdout.write()` or `process.stderr.write()` is now called during a start too.

A start that works prints the same as before.
