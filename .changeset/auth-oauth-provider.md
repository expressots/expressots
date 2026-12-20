---
"@expressots/auth": minor
---

New `@expressots/auth` package: native OAuth2/OIDC authorization-code login with PKCE for the guard framework, implementing Option A of #942.

- `OAuthClient`: framework-agnostic `startLogin()` redirect builder and `handleCallback()` completing the flow - single-use state validation, code exchange with the PKCE verifier, profile resolution from the OIDC id token or the provider userinfo endpoint.
- Provider presets for Google and GitHub, plus `discoverOidcProvider(issuer)` for any OIDC-compliant issuer.
- Pending-login state lives in a process-wide TTL-bound store independent of injection scope, so the request-scoped default of `@provide` cannot break the login/callback pair.
- `signSessionToken` / `verifySessionToken`: minimal HS256 session JWT helpers for issuing a cookie or bearer credential after login, no external dependency.
- Working example in `examples/16-oauth-login`: Google login protecting routes with `RequireAuthentication` and `RequireRoles`, covered by an integration test driving the full flow. See `docs/authentication.md` for the session vs JWT vs OAuth guide.
