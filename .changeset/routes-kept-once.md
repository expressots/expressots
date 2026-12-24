---
"@expressots/adapter-express": patch
---

A route is kept once for the "Did you mean" suggestions of a 404. Each start of an application in the same process added its routes again, so a missing route was answered more slowly with every application a test run had started. Suggestions are on outside production only.
