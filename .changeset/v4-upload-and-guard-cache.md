---
"@expressots/core": patch
"@expressots/adapter-express": patch
---

Two security fixes for v4 applications:

- **`@FileUpload()`:** the request is answered once the upload and the handler are done. It was answered before, and the second answer ended the server process. An upload multer refuses gets its 400 also where the handler does not take the response, and an error of the handler reaches the error handler.
- **Guards given as a class**, such as `@UseGuards(AuthenticatedGuard)`: an answer is remembered for the request itself, no longer for its id. A caller who repeated the id of another request could get in where the application takes the id from a header. Nothing is kept once the request is gone; memory grew with every request a guard let in.
