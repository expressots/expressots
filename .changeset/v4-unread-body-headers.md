---
"@expressots/adapter-express": patch
---

The answer to a request body that cannot be read (broken JSON, too large, an unknown charset or encoding) carries the headers of `helmet` and `cors`, as the application's other answers do. It had neither where the parsers come first: with every preset that has `security`, with `parse()` before `security()`, with `add(express.json())` before `add(helmet())`, and in `micro()`. A page on an allowed origin can now read the `400`, `413` or `415`, and `X-Powered-By` is gone from it where `helmet` removes it.

Nothing has to change in an application, and its middleware runs in the same order. Inside `addConditional()` or a middleware of your own, `helmet` and `cors` still count only from where they stand: register them before `parse()` there.
