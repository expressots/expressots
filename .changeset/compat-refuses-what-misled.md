---
"@expressots/compat": major
"@expressots/adapter-express": major
---

A v4 application that asks for something it would not get is now told so at the start. A class with a custom scope refuses the start (EXP4013), as does a class that extends `GuardCache` and overrides a method (EXP4019). `SecurityContext`, `ISecurityContext`, `PermissionPreloaderMiddleware`, `defaultAuthorizationConfig` and the options `enableCaching`, `enablePreloading`, `scopeExtractors` and `defaultGuardPriority`, which had no effect, are removed. A subclass of `PermissionGuard` in the container asks the principal, as every other guard does.

`ValidateDTO()` and a route validated by a class with rules refuse the start (EXP3002) when class-validator or class-transformer is not installed.

In production an error answer carries the text of an error only when it is meant for the client: an `AppError`, or an error with `expose: true`. Any other error keeps its 4xx status and gets the general text, and the log has the whole error. This also holds for `details`, `errorCode`, `validationErrors` and for an error that a validator throws. With `problemJson`, a refusal no longer repeats the members of 4.x's own answer beside those of the problem document.

A class whose constructor would get its arguments in the wrong places refuses the start (EXP1002): one with its own `@unmanaged()` before a parameter that the container fills, or with undecorated parameters below a base class that has `@unmanaged()`. When several dependencies or deactivations fail, the caller gets the first error and the log has the later ones; they no longer end the process.
