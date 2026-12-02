---
"@expressots/studio-agent": patch
---

Studio's diff coverage finds the changed lines when the project's path is
spelled differently from the way git spells it.

git reports the repository root its own way: links resolved and, on Windows,
short names (`RUNNER~1`) expanded and the drive letter in upper case. The
changed files were matched to the coverage report by comparing the two paths
as text, so a project opened through a link, or from a terminal that reports
`c:\`, matched nothing and diff coverage showed no changed lines at all. Both
paths now go through one spelling before they are compared.

git is also run directly on Windows now, not through the command interpreter,
which rewrote the arguments it was given.
