---
"@expressots/compat": major
"@expressots/adapter-express": major
---

A v4 application that asks for something it would not get is now told so at the start. A class with a custom scope refuses the start, or the load of a lazy module (EXP4013), as does a class that extends `GuardCache` and overrides a method (EXP4019). `SecurityContext`, `ISecurityContext`, `PermissionPreloaderMiddleware`, `defaultAuthorizationConfig` and the options `enableCaching`, `enablePreloading`, `scopeExtractors` and `defaultGuardPriority`, which had no effect, are removed. A subclass of `PermissionGuard` in the container asks the principal, as every other guard does.

`ValidateDTO()` and a route validated by a class with rules refuse the start (EXP3002) when class-validator or class-transformer is not installed.

In production an error answer carries the text of an error only when it is meant for the client: an `AppError`, or an error with `expose: true`. Any other error keeps its 4xx status and gets the general text, and the log has the whole error. This also holds for `details`, `errorCode`, `validationErrors` and for an error that a validator throws or that a `fileFilter` of `@FileUpload()` calls back with, and `showStackTrace` then shows the calls without the message. `setErrorHandler()` without `problemJson` now logs what it answers with a 5xx. With `problemJson`, a refusal no longer repeats the members of 4.x's own answer beside those of the problem document.

A class whose constructor would get its arguments in the wrong places refuses the start (EXP1002): one with its own `@unmanaged()` before a parameter that the container fills, or with undecorated parameters below a base class that has `@unmanaged()`. When several dependencies or deactivations fail, the caller gets the first error and the log has the later ones; they no longer end the process.

The test helpers do what they are asked or say that they cannot. `cleanup()` and `close()` of `createTestApp()` run the providers' `shutdown()` and `serverShutdown()` by default (`shutdown: false` turns it off), and put back all of `process.env`. A mock without a value (EXP4015), `attach()` and an SQL `UPDATE` in the test database (EXP4006) throw, an application without a container is refused with EXP1014, and a snapshot that does not exist fails when `CI` is set. Options without effect and `verifyAllMocks()` are deprecated.
