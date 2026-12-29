---
"@expressots/core": patch
---

EXP1003 names a fix that also works for a token. For `{ provide: NAME, useFactory }`, injected by a class made once, it said to mark the token with `@provideSingleton()`, which only a class can take. It now says: mark its class with `@provideSingleton()`, or list it with `scope: "application"`, or pass it as an argument.
