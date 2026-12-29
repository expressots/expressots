---
"@expressots/adapter-express": patch
"@expressots/compat": patch
---

The answer to a request body that cannot be read (broken JSON, too large, an unknown charset or encoding) carries the headers of `helmet` and `cors`, as the application's other answers do. It had neither where the parsers come first: with every preset that has `security`, with `parse()` before `security()`, with `add(express.json())` before `add(helmet())`, and in `micro()`. A page on an allowed origin can now read the `400`, `413` or `415`, and `X-Powered-By` is gone from it where `helmet` removes it.

This works with `helmet` 6 to 9. Nothing has to change in an application, and its middleware runs in the same order. In these cases `helmet` and `cors` still count only from where they stand, so register them before the parsers:

- inside `addConditional()` or a middleware of your own;
- when you call `helmet()` or `cors()` yourself and a bundler has put the package into your own file, or the package is found neither from the working directory nor from the script that was started.

`helmet` 9 returns a function without a name. The view of the middleware pipeline and Studio now show it as `helmetMiddleware`, in the category `security`, as they show earlier versions. `getRecommendations()` no longer says that security headers are missing in production when you added `helmet()` yourself.
