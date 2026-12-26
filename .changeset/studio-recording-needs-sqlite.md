---
"@expressots/studio-agent": patch
"@expressots/studio": patch
---

"Resume recording" no longer turns on without storing anything. On a Node.js without built-in SQLite the agent refuses, recording stays off, and Studio shows why and which Node.js to use: 24 or later, or 22.13 or a later 22. The same goes for a database that cannot be opened. An agent started with `enableRecording: false` now stores requests once recording is resumed.
