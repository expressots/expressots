---
"@expressots/adapter-express": patch
---

Three answers no longer repeat the text of an internal error: each answers with a fixed sentence and logs the cause, with the route and the stack. The statuses are as before.

- `@FileUpload()`: when the storage fails, the answer is `{ "error": "The upload could not be processed." }`. An error thrown by a `fileFilter` is answered and logged like any other failed upload. What multer, the form's parser or the callback of your `fileFilter` says still reaches the caller word for word. To tell the caller something from a storage, pass an `AppError` on.
- A lazy module that cannot be loaded: `Failed to load module for route '/admin'.`
- `createProxy()`: 502, 503 and 504 no longer have the member `service`, which held the address of the target, and `message` of a 502 is a fixed sentence. `error` is as before. If a client of yours reads `service`, remove that.
