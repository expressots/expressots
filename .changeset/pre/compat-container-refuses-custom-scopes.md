---
"@expressots/compat": major
---

A class with a custom scope, as in `inScope("tenant")` or `@provideInScope(X, "tenant")`, is refused wherever it is bound (EXP4013): it would have one instance for all requests, while its name promises one for each tenant. Every container now refuses to give an instance of one, a child container and one of your own too. Once the application has started, `inScope()` with such a name throws at that line, on the application's container and on a child made from it. The check at the start still names every such class at once, and now also a service that extends a controller. A controller in a module with a scope is made for each request, as before.

This also refuses a custom scope in a child container that is made anew for each request, although nothing is shared there. Use `inSingletonScope()` in that child container instead.

`ScopeRegistry` and `globalScopeRegistry` are deprecated: the container no longer keeps an instance in them.
