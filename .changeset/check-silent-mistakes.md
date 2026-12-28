---
"@expressots/cli": patch
---

`expressots check` names five more mistakes of a v5 project that nothing showed until a request, or ever, each with its place, why, and the fix as code.

- It warns of a class with `@onEvent()` that no module lists: it never hears its event (`EXP4002`).
- It fails for a path and a schema that do not fit: a `params` schema with a field the path does not have, a `body` schema on a `GET`, and `/{id}` in place of `/:id`. It warns of a parameter twice in one path (`EXP4006`).
- It fails for a handler that cannot be called: a static or `#private` method, a getter, or one named by a symbol (`EXP1016`).
- It fails for a route handler that changes its frozen controller, (`EXP1010`). The fix is a local variable for what comes from the request, and a provider for what all requests share, such as a count. Where `check` cannot tell, it gives both, the local variable first. In a method that is no route it warns.
- It warns of a method with nearly the name of `bootstrap()` or `shutdown()`, or NestJS's name for it (`EXP1016`).
