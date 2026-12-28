---
"@expressots/core": patch
---

A route's body schema is no longer given raw bytes. A body whose content type is missing or not one that is parsed (JSON, a form, multipart, text) is refused with 400 at once: the schema is given `null` in place of the bytes, also where it is `.optional()`. A route that wants raw bytes has no body schema and reads `body`. A schema that asks for them, such as `z.instanceof(Uint8Array)`, now answers 400, and one that accepts `null` gets `null`.
