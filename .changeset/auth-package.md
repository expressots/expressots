---
"@expressots/auth": minor
---

New package: `@expressots/auth`, sign in with Google, GitHub or any OpenID Connect provider, for ExpressoTS 5 (`@expressots/core`). It runs on Node and on Workers, on Web Crypto and `fetch`, with no dependency of its own.

- `createAuth({ origin, secret, providers: [google({ clientId, clientSecret })] })` gives a module with the routes (`GET /auth/<provider>`, its `/callback`, `POST /auth/logout`) and an authenticator for `createApp()`. After the callback a signed cookie holds the session, eight hours unless `sessionMaxAge` says otherwise, and a handler reads `principal.details`.
- `onSignIn` names a class that finds or creates the application's user, gives roles, refuses an account, or starts the application's own session.
- **Checked on every sign-in:** the state is in a signed `__Host-` cookie, bound to the browser, the provider and the application's origin, for ten minutes; PKCE (S256); for OpenID Connect the ID token's signature (RS256 or ES256, with key rotation), issuer, audience, expiry, issue time and nonce; the discovery document's issuer.
- Sign-ins at the same time share one fetch of the provider's discovery document and of its keys. On Workers each request fetches its own, since a request there cannot wait for another's fetch; what one has fetched is kept for all.
- For a key not seen before, the keys are fetched again, at most once a second on Node. A token that comes sooner waits, and is not refused.
- An account's key is `"<provider>:<subject>"`, never an email. Redirects go only to the application's own origin.
- `secret` takes a list, so it can be changed without signing everyone out: the first signs, any verifies. Use one per deployment.
- Without `onSignIn`, every account of a provider is accepted. Logging out deletes the session's cookie and does not revoke it.
- A missing secret, or an option that cannot be used, stops the start and is named (EXP1011). The same code is in the log, and the caller gets a 500, when `onSignIn` returns a session over 4096 bytes: return less in `details`, such as only the user's id. A sign-in that expired, was cancelled or was refused is EXP2007 (400 or 403), a failing provider EXP2008 (502); neither repeats what the provider sent.
- A sign-in that fails with a 5xx, such as EXP2008, is logged: one line of JSON in production, as other unexpected errors are. The line holds the error, and never the request's query, where the code is. It follows the `environment` given to `createApp()`, else `NODE_ENV`; with neither, it is production.
- The ESM files are published without comments, except the marks that bundlers and other tools read. The declarations keep their JSDoc.

The provider endpoints and the PKCE helper are from flaviomartil's #1062. Thank you.
