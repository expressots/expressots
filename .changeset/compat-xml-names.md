---
"@expressots/compat": patch
---

An answer as XML has valid names: the root's, the items', the attributes' and those of an object's keys. Each character that an XML name cannot have becomes `_`, and a name that begins with a digit, `-` or `.` gets `_` in front: `unit price` is `<unit_price>`, `2nd` is `<_2nd>`. A name that is valid stays as it is, letters outside ASCII included.
