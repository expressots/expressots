---
"@expressots/adapter-express": patch
---

- `ServiceProxy`: each `Set-Cookie` header of the service reaches the caller. Only the last one did.
- `ServiceClient`: the path of a call has no `..` segment; one that has is refused with an error that names the fix. Write such a path out.
- A route with more than one upload handler, such as two `@FileUpload()`, is named in a warning at the start, with the fix. The body of a request is read once, so such a route refuses every form.
