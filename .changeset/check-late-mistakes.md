---
"@expressots/cli": patch
---

- `check` of a v5 project finds an abstract class that is created itself, by `@provideSingleton()`, a list or `useClass`: a request answered 500 where it needs what the class leaves to its subclasses. It names the missing members and the entry to write (`EXP1016`).
- It finds a listed class that inherits its routes and has no `@controller()`: they answered 404 (`EXP1016`).
- It names the misspelt key and the line of a provider entry without `provide`, and the class or token of one that says no way to make it, also where there are several.
- A function in `guards` or `interceptors` is found through a list with a name, too, and has a code and a place where the source does not show it. A function that makes a guard is told to be called, also where `new` takes it and the application starts with a guard of `undefined` (`EXP4006`).
- The warning of a factory that gives a promise covers one that is not `async` itself: `useFactory: () => connect()`.
