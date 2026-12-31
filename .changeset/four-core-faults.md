---
"@expressots/micro": patch
"@expressots/core": patch
---

Mistakes that ended in an error without a fix now name one:

- A function in `guards` or `interceptors`, and a `useClass` that is no class, stop the start with EXP4006. A provider that something needs and that has no `useClass`, `useValue` or `useFactory` stops it with EXP1016. Both were a `TypeError` without a code.
- EXP1003 names `createApp()` where a guard, an interceptor or the authenticator itself is made per request. The name was empty.
- The fixes of EXP1003 and EXP1008 also work for a class listed with `useClass`: list it with `scope: "application"`.
- A handler that reads the request's body again, as with `request.formData()`, gets an error that points to the handler's `body`.
