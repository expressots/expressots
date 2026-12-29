---
"@expressots/adapter-express": patch
---

The error of an async middleware given as an instance is answered now, like that of a function or a class: `@Get("/", new Audit())`, on a controller, in `when()`, `unless()`, `combine()` and `sequence()`, and for a `BaseMiddleware`. A promise that rejects without an error, there and in `validateBody()`, is answered with 500 too, and a class may return the promise of any library.
