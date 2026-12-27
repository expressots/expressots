# The first release of @expressots/auth

This package is **not on npm yet**. On 2026-12-23 the maintainer decided to publish it only after a real sign-in with Google and with GitHub was tried. Until then it is `"private": true`: it is built and tested with the others, gets their version, and is neither published nor tagged.

To publish it:

1. Try the sign-in: [`examples/16-oauth-sign-in`](../../examples/16-oauth-sign-in/README.md#run-it) says how, from a checkout.
2. Remove `"private": true` from `package.json`.
3. Copy the changeset below to `.changeset/auth-package.md`.
4. Correct the texts that say it is not on npm: `git grep -n "not on npm"`, which also finds the skip in `examples/scripts/test-all.sh`.
5. Tell users about it again. `git log -- packages/auth/FIRST-RELEASE.md` leads to the commit that took these out:
   - `templates/v5-preview/docs/agents.md` (they were in `AGENTS.md`): the line on signing in, the one on cookies, and the rows EXP1011, EXP2007 and EXP2008;
   - `packages/core/README.md`, `packages/core/llms.txt` and the comment on `cookie()`: `@expressots/auth` for a session.
6. Delete this file, and the line about it in `.changeset/README.md`.

## Its changeset

Add to it what changes here until then; do not write a changeset for this package in `.changeset/`.

```md
---
"@expressots/auth": minor
---

New package: `@expressots/auth`, sign in with Google, GitHub or any OpenID Connect provider, for the v5 preview (`@expressots/core/next`). It runs on Node and on Workers, on Web Crypto and `fetch`, with no dependency of its own.

- `createAuth({ origin, secret, providers: [google({ clientId, clientSecret })] })` gives a module with the routes (`GET /auth/<provider>`, its `/callback`, `POST /auth/logout`) and an authenticator for `createApp()`. After the callback a signed cookie holds the session, and a handler reads `principal.details`.
- `onSignIn` names a class that finds or creates the application's user, gives roles, refuses an account, or starts the application's own session.
- **Checked on every sign-in:** the state is in a signed `__Host-` cookie, bound to the browser, the provider and the application's origin, for ten minutes; PKCE (S256); for OpenID Connect the ID token's signature (RS256 or ES256, with key rotation), issuer, audience, expiry and nonce; the discovery document's issuer.
- Sign-ins at the same time share one fetch of the provider's discovery document and of its keys. On Workers each request fetches its own, since a request there cannot wait for another's fetch; what one has fetched is kept for all.
- For a key not seen before, the keys are fetched again, at most once a second on Node. A token that comes sooner waits, and is not refused.
- An account's key is `"<provider>:<subject>"`, never an email. Redirects go only to the application's own origin.
- `secret` takes a list, so it can be changed without signing everyone out: the first signs, any verifies. Use one per deployment.
- Without `onSignIn`, every account of a provider is accepted. Logging out deletes the session's cookie and does not revoke it.
- A missing secret stops the start and is named (EXP1011). A refused sign-in is EXP2007 and a failing provider EXP2008; neither repeats what the provider sent.
- A failed sign-in is one line of JSON in the log in production, as other unexpected errors are. The line holds the error, and never the request's query, where the code is. It follows the application's `environment`: the one given to `createApp()`, else `NODE_ENV`.
- The ESM files are published without comments, except the marks that bundlers and other tools read. The declarations keep their JSDoc.

The provider endpoints and the PKCE helper are from flaviomartil's #1062. Thank you.
```
