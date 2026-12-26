---
"@expressots/studio-agent": patch
---

A recorded request shows its cookies under the names the application was sent: only the "; " between two cookies is removed, and every name is recorded, also `__proto__`. "Apply fix" checks the name and the version of a package against npm's rules before it starts `npm install`, and a refusal names the value and what is allowed. `buildFixArgs()` and `runFix()` take one exact version, such as `1.2.3`, not a range or a tag.
