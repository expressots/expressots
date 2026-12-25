---
"@expressots/micro": patch
---

Smaller, with the same answers and the same speed: middleware is kept in the route index like a route without a method, and an error's problem document is built in one step.

`problemFromError()` and `problemResponse()` give the same JSON as before. The object `problemFromError()` returns now has every member, and one that does not apply is `undefined` where it was absent.
