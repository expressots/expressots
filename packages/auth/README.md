# @expressots/auth

OAuth2 / OIDC authorization-code login with PKCE for ExpressoTS, designed
to plug straight into the guard framework (`@UseGuards`, `RequireAuthentication`).

- `OAuthClient` - framework-agnostic authorization-code client: `startLogin()`
  produces the redirect URL, `handleCallback()` validates the single-use
  state, exchanges the code with the PKCE verifier and returns a normalized
  profile.
- Provider presets: `google`, `github`, plus `discoverOidcProvider(issuer)`
  for any OIDC-compliant issuer.
- `signSessionToken` / `verifySessionToken` - minimal HS256 session JWT
  helpers for cookie or bearer based sessions after login.

State for pending logins lives in a process-wide store, so the flow
completes correctly regardless of the injection scope the client is bound
with (`@provide` is request-scoped by default in ExpressoTS).

See `examples/16-oauth-login` for a working Google login wired end-to-end.
