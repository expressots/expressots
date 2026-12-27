---
"@expressots/compat": patch
"@expressots/adapter-express": patch
---

Every middleware given to `this.Middleware.add()` runs, in the order it was added: two functions of one name, two instances of one `ExpressoMiddleware` class, and two entries for one path. The second is `name (2)` in the pipeline, in Studio and for `remove()`. The very same function or instance, added again for the same path or again without one, runs once, with a warning; the other middleware of its entry run. A second `parse()`, `security()`, `compress()`, `session()`, `logger()` or `static()` still adds nothing, and the warning now says that its options have no effect and how to set them. To replace the first, it names the entry as the pipeline lists it, such as `jsonParser (2)` beside a parser of your own.
