---
"@expressots/auth": minor
---

New package: `@expressots/auth`, sign in with Google, GitHub or any OpenID Connect provider, for the v5 preview (`@expressots/core/next`). It runs on Node and on Workers, on Web Crypto and `fetch`, with no dependency of its own.

- `createAuth({ origin, secret, providers: [google({ clientId, clientSecret })] })` gives a module with the routes (`GET /auth/<provider>`, its `/callback`, `POST /auth/logout`) and an authenticator for `createApp()`. After the callback a signed cookie holds the session, and a handler reads `principal.details`.
- `onSignIn` names a class that finds or creates the application's user, gives roles, refuses an account, or starts the application's own session.
- **Checked on every sign-in:** the state is in a signed `__Host-` cookie, bound to the browser, the provider and the application's origin, for ten minutes; PKCE (S256); for OpenID Connect the ID token's signature (RS256 or ES256, with key rotation), issuer, audience, expiry and nonce; the discovery document's issuer.
- An account's key is `"<provider>:<subject>"`, never an email. Redirects go only to the application's own origin.
- `secret` takes a list, so it can be changed without signing everyone out: the first signs, any verifies. Use one per deployment.
- Without `onSignIn`, every account of a provider is accepted. Logging out deletes the session's cookie and does not revoke it.
- A missing secret stops the start and is named (EXP1011). A refused sign-in is EXP2007 and a failing provider EXP2008; neither repeats what the provider sent.

The provider endpoints and the PKCE helper are from flaviomartil's #1062. Thank you.
