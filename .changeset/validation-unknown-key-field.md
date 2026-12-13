---
"@expressots/core": patch
---

A validation error for a key the schema does not allow names that key in `field`. With a zod `strictObject`, a body carrying `role` was answered with `{ "field": "", "message": "Unrecognized key: \"role\"" }`, so a client could not tell which key to remove. Each unknown key is now its own error, `{ "field": "role", "message": "Unrecognized key: \"role\"", "code": "unrecognized_keys" }`, and a nested one carries its full path, such as `profile.admin`. Other validation errors are unchanged.
