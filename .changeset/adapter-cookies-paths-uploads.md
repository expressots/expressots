---
"@expressots/adapter-express": patch
---

- `ServiceProxy`: each `Set-Cookie` header of the service reaches the caller. Only the last one did.
- `ServiceProxy`: an image, a PDF, a zip and text in another charset than UTF-8 arrive byte for byte, with the service's `Content-Type`. They were decoded as UTF-8 text, which damaged them. The answer to `HEAD` has the service's type and length.
- `ServiceProxy` and `ServiceClient`: `timeout` also ends an answer that stops in the middle: when nothing more has arrived for `timeout` ms, the proxy answers 504 and the client throws "Request timeout". It is retried and counted as no answer in time. A long answer that keeps coming is not cut.
- `ServiceClient`: the path of a call has no `..` segment; one that has is refused with an error that names the fix. Write such a path out.
- A route with more than one upload handler, such as two `@FileUpload()`, is named in a warning at the start, with the fix. The body of a request is read once, so such a route refuses every form.
