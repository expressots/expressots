---
"@expressots/cli": patch
"@expressots/core": patch
---

`expressots check` names the wiring mistakes of a v5 project that the start lets pass, each with its class or token, the file, why, and the fix as code.

- It fails for a class with routes and no `@controller()`, a provider without `useClass`, `useValue` or `useFactory` or with one misspelt (`EXP1016`, new), a constructor with a required parameter (`EXP1002`) and a `status` no response can have (`EXP4006`).
- It warns of a controller without a route, a factory that gives a promise and a provider's unknown key (`EXP1016`).
- An error thrown in a constructor or a factory names the class or the token.
- `@expressots/compat` left in the place of `@expressots/core` after an upgrade is `EXP4022` (new), with the command that corrects it.

`createModule([UserController], [UserService])` is answered with the one list to write, no longer with `has no option "0"`.
