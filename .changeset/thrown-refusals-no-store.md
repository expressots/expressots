---
"@expressots/core": patch
"@expressots/micro": patch
---

**No cache keeps a 401 or 403 that the application's code throws.** A thrown 403, such as `new AppError("Not yours", 403)` after an ownership check in a service, is now answered with `Cache-Control: no-store`, as a guard's own refusal is. So is a thrown 401 where there is no `authenticate` to name a scheme, and the `HttpError` of an application made with `micro()`. A `Response` of your own keeps the headers you gave it, and no other status changes.
