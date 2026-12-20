# Authentication in ExpressoTS

ExpressoTS has three mainstream ways to know who is calling: sessions,
signed tokens (JWT), and OAuth2/OIDC social login. They are not mutually
exclusive; most real applications combine two of them. This page helps you
choose and shows how each one feeds the guard framework
(`@UseGuards`, `RequireAuthentication`, `RequireRoles`) through the
`AuthProvider` / `Principal` contract.

## The common contract

Whatever mechanism you pick, authentication in ExpressoTS always ends the
same way:

1. An `AuthProvider` inspects the incoming request once per request and
   returns a `Principal`.
2. Guards ask questions of that principal (`isAuthenticated`, `isInRole`,
   `isResourceOwner`).
3. Handlers read the principal with `@principal()`.

This means the transport of the credential (cookie, header, OAuth handshake)
never leaks into your business logic. Example applications:
`examples/02-jwt-authentication` for bearer JWT, `examples/16-oauth-login`
for OAuth2 social login.

## Sessions

A session is server-side state keyed by an opaque cookie value. The server
stores the user record (memory, Redis, database) and the cookie carries
only the key.

**Strengths**

- Instant revocation: delete the server record and the user is logged out.
- The cookie is opaque; nothing about the user is readable client-side.
- Mature CSRF protections are well understood (`SameSite` cookies plus a
  CSRF token for mutating routes).

**Costs**

- Server-side state: you need a shared store once you run more than one
  process.
- CSRF must be handled deliberately for browser clients.

Use sessions when your clients are browsers on your own domain and you want
reliable logout. Example 16 uses a hybrid: the cookie carries a signed,
self-contained token (no server store), which trades instant revocation for
zero infrastructure.

## JWT bearer tokens

A JSON Web Token is a signed, self-contained credential the client sends
in the `Authorization: Bearer <token>` header. See
`examples/02-jwt-authentication` for a complete implementation with login,
register, and `@RequireAuthentication`.

**Strengths**

- Stateless: no store needed; horizontal scaling is trivial.
- Natural for APIs consumed by mobile apps, CLIs and other services.

**Costs**

- No cheap revocation: a stolen token is valid until it expires. Keep
  access tokens short-lived (minutes) and pair them with refresh tokens.
- The payload is only encoded, not encrypted; never put secrets in it.
- Storing tokens in `localStorage` exposes them to XSS; prefer memory or
  httpOnly cookies for browser apps.

## OAuth2 / OIDC social login

OAuth2 lets users log in with Google, GitHub or any OIDC provider instead
of a password you store. In 2026 this is the recommended way to add "Login
with X" to an ExpressoTS application, and it is what `@expressots/auth`
implements.

The flow (authorization code with PKCE, the current best practice):

1. The browser hits your `/auth/google` endpoint. `OAuthClient.startLogin()`
   generates a `state` nonce and a PKCE verifier, remembers them in the
   shared state store, and you redirect the browser to Google.
2. Google sends the browser back to your callback URL with a `code` and
   the same `state`. `OAuthClient.handleCallback()` validates the state
   (single-use, ten-minute TTL), exchanges the code for tokens sending the
   PKCE verifier, and reads the profile from the OIDC id token or the
   provider's userinfo endpoint.
3. You now know exactly who the user is, verified by Google. Issue whatever
   local credential suits you: a session cookie (signed token) is the most
   common choice, and is what `examples/16-oauth-login` does.
4. From that point on, requests carry your local credential and the guard
   framework works exactly as it does for password-based login.

Note the layering: OAuth answers "who is this user at login time". It is
not itself the credential for subsequent API calls. That is the job of
your session or JWT layer, which is why the example issues a signed session
cookie after the callback completes.

`@expressots/auth` ships presets for Google and GitHub plus
`discoverOidcProvider(issuer)` for any OIDC-compliant provider. State for
pending logins is kept in a process-wide store rather than in DI-managed
instances, because `@provide` is request-scoped by default and the login
and callback are different requests.

## Choosing

| Client type                       | Recommended credential                          |
| --------------------------------- | ----------------------------------------------- |
| Browser app on your domain        | Session cookie (optionally signed-token hybrid) |
| Mobile app / CLI / service-to-svc | JWT bearer, short-lived with refresh            |
| User identity at first contact    | OAuth2/OIDC login, then either of the above     |

All three converge on the same `Principal` / guard model, so switching or
combining them does not touch your controllers or guards.
