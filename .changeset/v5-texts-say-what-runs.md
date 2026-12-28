---
"@expressots/core": patch
"@expressots/cli": patch
---

The texts that a developer or a coding agent works from say what the code does.

- **core:** `llms.txt` says that `serve()` opens no port and rejects with EXP4003 when a provider's `bootstrap()` fails, and that only an exported handler answers 503. It has better fixes for EXP1003, EXP2005 and EXP3003, and no longer lists the codes of `@expressots/auth`, which is not on npm.
- **cli:** a new project's `docs/agents.md` says the same, and explains events, middleware, values from a factory and `anyGuards()`. Its README says that you list an `@onEvent` handler in a module yourself. The help of `generate --priority` says what it orders: an event handler, or a v4 interceptor; lower runs first.
