---
"@expressots/core": minor
---

Dependency-injection errors now say who asked and what to change.

- An unbound dependency (`No matching bindings found for serviceIdentifier: X`)
  now names the class and constructor argument or property that asked for it,
  shows the dependency chain when it is more than one step, and says how to
  fix it. Code `EXP1001`.
- A constructor parameter the container cannot type
  (`Missing required @inject or @multiInject annotation`) now explains why it
  happens, including the case where the code works when compiled with `tsc`
  and fails under `tsx`, and says what to add. Code `EXP1002`.

The first line of each message is unchanged. Both errors are now instances of
the new `FrameworkError` class, which carries the code as `error.code`.

New exports: `FrameworkError`, `formatFrameworkError`, `frameworkErrorCodes`
and their types.
