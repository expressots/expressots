---
"@expressots/cli": minor
"@expressots/studio": minor
"@expressots/studio-agent": minor
---

`expressots inspect` prints the project's structure in one call: routes, controllers, services, providers, middleware, modules, and who asks the container for what.

Until now that picture existed only in the Studio UI, or had to be pieced
together by reading the source file by file. `expressots inspect` prints it as
text; `expressots inspect --json` prints one JSON object and nothing else, so it
can be piped into a parser.

- Read from source: nothing in the project is executed, and no application has
  to be running. It shows what the code declares.
- Routes are listed as the application serves them, with the global prefix
  applied, each with its controller, handler, file and line, and the class of
  its body when one is declared.
- File paths are relative to the project and every list is sorted, so the
  output is the same on any machine and can be compared between runs.
- `--src <path>` picks the folder to scan (default `./src`). A folder that
  does not exist is an error, not an empty report.

It needs `@expressots/studio` in the project and does not install it for you.

The report carries `"schemaVersion": 1`. Fields may be added without changing
it; a renamed or removed field will change it.
