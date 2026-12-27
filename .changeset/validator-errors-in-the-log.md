---
"@expressots/core": patch
---

v4: when a validator throws an error with a `code`, as those of system calls and of many libraries have, the 400 says "Validation failed unexpectedly" in production, and the error is logged. The text of an `AppError`, and of an error without a `code`, is sent as before. Development shows every text it showed before.

Check after the update: an error class of your own that has a `code` no longer sends its text in production when a validator throws it. Throw an `AppError` to send it.
