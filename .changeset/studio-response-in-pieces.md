---
"@expressots/studio-agent": patch
---

A response that an Express application writes in pieces (`res.write()` and then `res.end(last)`) is no longer recorded as its last piece only, and bytes that are not UTF-8 text, such as an image, are no longer recorded as text. Studio says why such a body is not recorded, and the comparison of a replay does not count it as a difference. `res.end(callback)` is recorded as an empty answer, `res.end(text, "base64")` as the text it sends, and an answer to `HEAD` without a body.
