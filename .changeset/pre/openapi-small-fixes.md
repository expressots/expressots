---
"@expressots/cli": patch
"@expressots/micro": patch
"@expressots/core": patch
---

`expressots openapi` and the texts about `rateLimit()` say more exactly what they do:

- In a v5 project `openapi` also stops when a route's path holds a secret from the environment, and the message shows the variable's name in its place. It knows more names: salts, seeds, signing names, `AUTH`, `BEARER` and names like `STRIPE_SK`. The README lists them.
- `openapi` stops with the reason and the fix when `expressots.config.ts` does not load. It took such a project for v4 and installed Studio.
- The README says that the document shows guards only, and that `x-guarded` does not say what a guard decides.
- The warning of `rateLimit()`, the README and `llms.txt` say what to do where no client address is known: on Bun and Deno start the application with `serve()`, on Workers use the platform's own rate limiting.
