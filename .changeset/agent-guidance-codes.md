---
"@expressots/core": patch
---

`llms.txt` now carries the error-code table, the three most common mistakes with their fixes, and the `check` and `inspect` commands.

The file ships with `@expressots/core` and is what `expressots llms` prints, so
a coding tool with no access to the documentation can still look up what
`EXP1002` means and what to change. The `AGENTS.md` of the application
templates carries the same table and commands.

A test keeps the tables complete: a code added to the framework's catalogue
without an entry in `llms.txt` fails the build.
