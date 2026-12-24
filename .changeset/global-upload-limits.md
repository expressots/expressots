---
"@expressots/adapter-express": patch
"@expressots/core": patch
---

Limits given to `Middleware.upload()` now count for `@FileUpload()`; an upload above them is refused with 400.

- The answer is the one a limit in the decorator gives, `{ "error": "File too large" }` for `fileSize`. All limits count: `fileSize`, `files`, `fields` and the others.
- A limit in the decorator wins over the global one of the same name. To let one route take more, give it its own: `@FileUpload({ fieldName: "video" }, { limits: { fileSize: 500 * 1024 * 1024 } })`.
- Look at the limits in your `Middleware.upload()` before you update, if you have uploads above them. A limit that multer refuses, such as `1.5` or `"10mb"` with multer 2.5, answers every `@FileUpload()` with 400 and is logged.
- Nothing else is taken from there: `destination` has no effect on `@FileUpload()` in v4, and the comments that promised it are corrected. 5.0 will use it.
