---
"@expressots/compat": patch
"@expressots/adapter-express": patch
---

Every middleware given to `this.Middleware.add()` runs, in the order it was added: two functions of one name, two instances of one `ExpressoMiddleware` class, and two entries for one path. The second is `name (2)` in the pipeline, in Studio and for `remove()`. The very same function or instance, added again for the same path or again without one, runs once, with a warning; the other middleware of its entry run. A second `parse()`, `security()`, `compress()`, `session()`, `logger()` or `static()` still adds nothing, and the warning now says that its options have no effect and how to set them. To replace the first, it names the entry as the pipeline lists it, such as `jsonParser (2)` beside a parser of your own.

Upload handlers of multer are the exception, for the body of a request can be read once. Of two that would read the same uploads, the first runs and the second is skipped, with a warning that names the fix: one handler, or a path for each. That holds for two without a path, two for one path, and one without a path followed by one for a path.
