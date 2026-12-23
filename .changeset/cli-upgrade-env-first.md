---
"@expressots/cli": patch
---

`expressots upgrade` writes `import "./env"` with an empty line after it, so that "Organize Imports" of an editor leaves it first, and takes a project that has it already, as the starters now do, as it is. An import without names below that of `app.ts`, such as `import "./env"`, blocks: v5 builds the application when `app.ts` is imported, so it would come too late.

The starters `application` and `application-with-events` load `.env` in `src/env.ts`, the first import of `src/main.ts`. A constant at the top of a file, such as `const SECRET = process.env.JWT_SECRET`, now sees `.env`; it was `undefined`, or the shell's value.
