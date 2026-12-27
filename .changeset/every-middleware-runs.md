---
"@expressots/core": patch
---

Every middleware given to `this.Middleware.add()` runs, in the order it was added: two functions of one name, two instances of one `ExpressoMiddleware` class, and two entries for one path. Until now the second was skipped with a warning, so look for `already exists. Skipping...` in the log of your start: what it names runs from now on. The second is `name (2)` in the pipeline, in Studio and for `remove()`. The very same function or instance, added again for the same path or again without one, runs once, with a warning; the other middleware of its entry run. A second `parse()`, `security()`, `compress()`, `session()`, `logger()` or `static()` still adds nothing, and the warning now says that its options have no effect and how to set them. To replace the first, it names the entry as the pipeline lists it, such as `jsonParser (2)` beside a parser of your own.

Upload handlers of multer are the exception, for the body of a request is read once. A second one without a path, or for the same path, is skipped with a warning, as before. Two of which one is for a path both stay, as do two for different paths and two in one entry. When both are for the same requests the first reads the uploads, and a warning names the path and the fix: one handler, or a path for each.
