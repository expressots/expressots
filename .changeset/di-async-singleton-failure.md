---
"@expressots/core": patch
---

A singleton that is created asynchronously and fails no longer ends the process when the caller of `getAsync()` handles the error. The next `getAsync()` tries again. When nobody handles the promise, Node still reports the error.

The same holds for a property that fails while the arguments of the constructor are awaited, and for an `unbind()` that was refused because the singleton was not ready yet. A constant whose asynchronous activation fails keeps its value for the next try; it was `null`.
