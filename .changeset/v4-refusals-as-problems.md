---
"@expressots/core": patch
"@expressots/adapter-express": patch
---

With `this.Middleware.setErrorHandler({ problemJson: true })`, four more refusals are RFC 9457 problem documents (`application/problem+json`). The statuses are as before. An application without the option gets the same answers as before, to the byte.

- `@FileUpload()`: `detail` is the text that was in `error`. The cause of a storage failure still goes to the log only.
- The rate limit of `security()` and of the presets (429): `detail` is the text that was the body. `Retry-After` and the rate limit headers stay, and a `handler` or `message` of your own stays the answer.
- Content negotiation with `strictMode: true` (406): `detail` is the text that was in `message`, and the new member `availableTypes` lists the formats the route offers.
- `ValidateDTO`: the same document as `@validatedBody()`, with `errorCode` `EXP3003` and `errors`, each with `field`, `message` and `code`. A field of a nested object is listed too, as `address.city`.

With the option on, a client that reads `error` of an upload, `error` and `message` of a 406, or `DTO`, `errorCode: 400` and `errorMessage` of `ValidateDTO`, has to read `detail` and `errors` instead.
