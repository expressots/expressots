---
"@expressots/core": patch
---

An application that `expressots check` starts always ends on Node 24 and 26 when it cannot start. Before, `process.exit()` could now and then hang there, because of a problem in Node itself (nodejs/node#64274).
