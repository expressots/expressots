# RFC: OAuth2/OIDC login strategy, Option A (native) vs Option B (Passport bridge)

- **Status:** Decision requested (design comment required by #942 before implementation)
- **Date:** 2026-12-20
- **Issue:** #942, supersedes #108

## Summary

#942 asks for a decision between a native `@expressots/auth` OAuth2/OIDC
provider (Option A) and a Passport bridge in the middleware registry
(Option B). This RFC recommends **Option A** and is implemented alongside
this document in `packages/auth` and `examples/16-oauth-login` so the
recommendation can be evaluated against working code rather than prose.

## Decision drivers

**Passport's programming model predates the guard framework.** Passport
strategies call `done(user)` into a middleware chain; ExpressoTS 4.x
resolves identity through `AuthProvider.getUser()` once per request and
expresses authorization in guards. A Passport bridge would authenticate
into `req.user` and then require a second, hand-written adapter to move
that object into the security context. That adapter is roughly the same
amount of code as the token exchange itself, and every user would write
their own copy of it.

**What users need from Passport is the strategies, not the framework.**
Google, GitHub and generic OIDC login are all the same authorization-code
flow with PKCE over different endpoints. In 2026 the protocol surface for
this is small and stable: one redirect builder, one form POST, one JSON
profile fetch. Node 20+ ships `fetch`, `crypto` PKCE primitives and
`URLSearchParams` natively, so a native implementation carries zero runtime
dependencies.

**Lifecycle and security posture.** State nonces and PKCE verifiers must
be single-use, TTL-bound and verifiable; owning that code lets the
framework enforce it instead of documenting it. The implementation keeps
pending-login state in a process-wide store independent of DI scope, so
the request-scoped default of `@provide` cannot break the flow.

## What Option B would still cost

- `passport` plus per-strategy packages (`passport-google-oauth20`,
  `passport-github2`, ...) as permanent dependencies, each with their own
  maintenance cadence.
- A documented-but-user-written glue layer from `req.user` into
  `Principal`, repeated in every application.
- Types for Express 5 are community-maintained and uneven across
  strategies.

## Proposal

Ship `@expressots/auth` with:

- `OAuthClient` implementing authorization-code + PKCE, framework-agnostic.
- Presets for Google and GitHub, plus `discoverOidcProvider(issuer)` for
  generic OIDC.
- Single-use, TTL-bound state store shared process-wide.
- HS256 session-token helpers (`signSessionToken` / `verifySessionToken`)
  so the post-login session cookie needs no extra dependency.

Ship `examples/16-oauth-login` wiring Google login end-to-end: redirect,
callback, signed session cookie, and routes protected with
`RequireAuthentication` / `RequireRoles`, covered by an integration test
that drives the full flow against a mocked Google token endpoint.

Should maintainers prefer Option B instead, the bridge is additive and
this package does not preclude it; the RFC and example make the trade-off
concrete.
