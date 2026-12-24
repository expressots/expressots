---
"@expressots/core": patch
---

v5 preview: `createApp(modules, { authenticate })` also takes a plain function, `(request, env) => ({ details, roles })` or `undefined` for no caller. It answers as a class with the same method does, and a 401 names `Bearer`. Write a class, as before, to `inject()` a provider or to name another `scheme`.

A class with no `authenticate()` method now stops the start of an application with guarded routes (EXP1007) instead of answering 500. So does a class that cannot be told from a function: a bound one, or one compiled to ES5 whose `authenticate` is a field and that has no decorator. Mark it `@provideSingleton()`.
