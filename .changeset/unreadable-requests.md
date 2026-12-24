---
"@expressots/core": patch
---

A request that cannot be read is answered with a sentence that says what to do.

- The `detail` for broken JSON, an unknown charset and an unknown `Content-Encoding` is a fixed text instead of the parser's message, and no longer repeats what was sent. The statuses are the same.
- With exception filters on, a path parameter that cannot be decoded, as in `/users/%zz`, is a 400 problem document. It was a 500.
