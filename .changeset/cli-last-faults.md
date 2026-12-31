---
"@expressots/cli": patch
---

- `expressots generate` refuses a `scaffoldPattern` it does not know, and names the four it does. It wrote files named `undefined.controller.ts`. It refuses a `--priority` that is no number too, where it wrote `priority: NaN`.
- `expressots generate` onto an existing file, where the input ends without an answer to "Overwrite?" as with `</dev/null`, writes nothing, names the file and exits with 1. It ended with 130 and no word of why. A piped answer, as in `yes | expressots g dto user`, counts as before.
- `expressots check` finds v4's API under the name of `@expressots/micro` (EXP4022) also where only `main.ts` imports it.
- `expressots check` no longer prints the source of an event class that has no name, and no longer takes a variable such as `KEYBOARD` for a secret.
- `expressots check`, `upgrade`, `studio` and `openapi` name the install command of the project's package manager where they still said npm. The fix of EXP4022 goes by the `packageManager` field too.
- `expressots upgrade` takes the comments of v4's lifecycle methods away with the methods.
- `expressots upgrade --write` stops the check it started when it is stopped itself, and a check that takes too long is stopped with every process it started, late ones too.
