---
"@expressots/cli": patch
---

`expressots upgrade` blocks every module where a helper puts a guard or an interceptor on a class that the call does not name, as in `const all = [MyController]; all.forEach(lock)`. The fix is the decorator on the class itself.
