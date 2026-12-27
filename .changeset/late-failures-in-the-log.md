---
"@expressots/core": patch
---

v4: when a dependency fails and another one, made asynchronously, fails after it, the caller gets the first error as before. The later one is now logged once, and the application goes on. The same goes for a dependency that `get()` found to be asynchronous, for the bindings of a `@multiInject()`, and for the deactivations of `unbind()`, `unbindAsync()`, `unbindAll()` and `unbindAllAsync()`.
