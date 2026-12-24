---
"@expressots/core": patch
---

The testing helpers accept the classes people have.

- `mockProvider`, `createMockObject`, `app.get`, `app.isBound`, `app.overrideProvider` and `mockProviders` take a class whose constructor has typed parameters. `constructor(private repo: UserRepository)` was refused with TS2345 ("Type 'unknown' is not assignable to type 'UserRepository'").
- `mocks.UserRepository.findById` and `createMockObject(UserRepository).findById` compile, and a method that no dependency has does not. What `createMockObject()` returns can be given to a constructor that asks for the class.
