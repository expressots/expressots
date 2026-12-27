---
"@expressots/core": patch
---

v4: when a dependency fails at once while another one, made asynchronously, is still being made, the caller gets the first error as before. If the other one fails too, its error is now logged once, and the application goes on. This also holds for the bindings of a `@multiInject()`. When both fail asynchronously, only the first error is reported, as before.

Also logged once: the later failure of a dependency that `get()` found to be asynchronous, and of the deactivations of `unbind()`, `unbindAsync()`, `unbindAll()` and `unbindAllAsync()`.
