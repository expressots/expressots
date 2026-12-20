# 16-oauth-login

OAuth2/OIDC social login with `@expressots/auth` (authorization-code flow
with PKCE), a signed session cookie, and routes protected by the guard
framework: `RequireAuthentication` and `RequireRoles`.

## Documentation

- [Authentication guide](https://doc.expresso-ts.com/docs/guides/authentication)
- [Guards](https://doc.expresso-ts.com/docs/features/guards)

## Quick start

```bash
npm install
cp .env.example .env
# Fill in GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET from the Google Cloud
# console; register http://localhost:3000/api/auth/google/callback as the
# redirect URI.
npm run dev
```

### Try it in a browser

1. Open `http://localhost:3000/api/auth/google` - you are redirected to
   Google's consent screen.
2. After consent, Google redirects back to the callback, which sets an
   httpOnly `session` cookie and forwards you to `/api/users/me`.
3. `GET /api/users/admin` is additionally guarded with `RequireRoles("admin")`
   and answers 403 for a regular login.
4. `GET /api/auth/logout` clears the session cookie.

## How it fits together

```
browser -> GET /api/auth/google
        -> 302 to Google (state nonce + PKCE challenge)
browser -> Google consent -> GET /api/auth/google/callback?code&state
        -> state validated (single-use), code exchanged with PKCE verifier
        -> profile read from the OIDC id token
        -> signed session cookie issued, redirect to /api/users/me
```

Pending-login state lives in a process-wide store inside `@expressots/auth`,
so the flow is correct regardless of the injection scope the client is
registered with (`@provide` is request-scoped by default in ExpressoTS).

## Tests

```bash
npm test
```

The integration test drives the whole flow (redirect, callback, cookie,
guarded route, state replay rejection) against a mocked Google token
endpoint.
