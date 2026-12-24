---
"@expressots/core": patch
"@expressots/adapter-express": patch
---

With `setErrorHandler({ problemJson: true })`, four more refusals are RFC 9457 problem documents (`application/problem+json`). The statuses are as before, and the documents keep the members the answers had, so a client can go on reading them in 4.x. New code reads `detail` and `errors`: 5.0 drops the old members. An application without the option gets the same answers as before, to the byte.

- `@FileUpload()`: `detail` is the text of the old member `error`. The cause of a storage failure still goes to the log only.
- Content negotiation with `strictMode: true` (406): the new member `availableTypes` lists the formats the route offers. `error` and `message` stay.
- `ValidateDTO`: the document of `@validatedBody()`, whose `errors` each have `field`, `message` and `code`. A field of a nested object is listed too, as `address.city`. `DTO` and `errorMessage` stay. **`errorCode` changes from `400` to `"EXP3003"`**, as in the other validation answers; the number is in `status`. It follows the option in `micro()` and `createMicroAPI()` too.
- The rate limit of `security()` and of the presets (429): **the answer was plain text, so nothing of it can be kept**. `detail` is that text. `Retry-After` and the rate limit headers stay, and a `handler` or `message` of your own stays the answer.
