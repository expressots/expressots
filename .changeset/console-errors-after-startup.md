---
"@expressots/adapter-express": patch
---

`console.error(error)` in an `AppExpress` application prints the error's message and stack again, instead of `{}`. The application replaces the console methods while it starts, to show its banner first, and the methods it left in place afterwards printed objects with `JSON.stringify`, which drops an `Error`'s `message` and `stack`. They now format their arguments as Node's own `console` does: an `Error` with its stack, objects inspected, and placeholders such as `%s` and `%d` filled in.

Express 5.3.0 made this visible in production: it logs an error that no handler answered with `console.error(error)`, so such an error was logged as `{}`. Applications built with `micro()` were not affected.
