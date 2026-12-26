---
"@expressots/compat": major
"@expressots/adapter-express": major
---

A v4 application that asks for something it would not get is now told so at the start. A class with a custom scope refuses the start (EXP4013), as does a class that extends `GuardCache` and overrides a method (EXP4019). `SecurityContext`, `ISecurityContext`, `PermissionPreloaderMiddleware`, `defaultAuthorizationConfig` and the options `enableCaching`, `enablePreloading`, `scopeExtractors` and `defaultGuardPriority`, which had no effect, are removed. A subclass of `PermissionGuard` in the container asks the principal, as every other guard does.

`ValidateDTO()` and a route validated by a class with rules refuse the start (EXP3002) when class-validator or class-transformer is not installed.
