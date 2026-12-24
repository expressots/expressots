---
"@expressots/core": patch
---

When a provider extends a class without a decorator, such as one from a library, the error now names the provider, who asked for it and the fix, with code EXP1002. Before, it was `Missing required @injectable annotation in: r.`, with the shortened name of the library's class alone. A bound class that has no decorator itself, and a property with `@named()` but no `@inject()`, get the same. The old words are still in the message, and nothing that resolved before is refused.
