---
"@expressots/core": patch
"@expressots/adapter-express": patch
---

Body validation with a class-validator class now runs. It was being skipped.

With `this.Middleware.addValidation()` on, a body typed with a class-validator
class (`@body() dto: CreateUserDto`) was never checked against the class's
rules. The framework reported class-validator and class-transformer as "not
installed" although they were, skipped validation, and let the request through.

**What changes for an application:** a body that breaks the class's rules is
now answered with `400`, as documented. Requests that were wrongly accepted
before will start to be rejected.

What was wrong, and is fixed:

- CommonJS applications: the adapter loaded the validation adapter with a
  dynamic `import("@expressots/core")`, which loads core's ESM build as a
  second copy of the framework. It is now a static import.
- ES module applications: core's ESM build could not load any optional package
  (class-validator, class-transformer, zod, render engines, multer), nor write
  an in-memory database snapshot to a file, because it relied on `require` and
  on `import.meta` read through `eval`. It now resolves packages from the
  application in both builds.
- Applications tested with Jest: an application with validation on could not
  start, because Jest refuses an `import()` made by the code it runs. The
  import is static now, and optional packages are loaded with `require` where
  `import()` is refused.
- The warning for a package that is installed but fails to load no longer says
  "not installed": it gives the reason.
- `class-transformer` is declared as an optional peer dependency of
  `@expressots/core`, next to `class-validator`. Validation needs both.

Validation is still skipped, with a warning, when one of the two packages is
missing. A build that does not emit decorator metadata (tsx, esbuild) still
cannot tell which class a body is.
