# 03-authorization-rbac

Role and permission based authorization with `@RequireRoles`, `@RequirePermissions`, and JWT authentication.

## Documentation

- [Guards & Authorization](https://doc.expresso-ts.com/docs/features/guards)
- [Authorization setup](https://doc.expresso-ts.com/docs/features/authorization)
- [Authentication guide](https://doc.expresso-ts.com/docs/guides/authentication)

## Quick start

```bash
npm install
cp .env.example .env
# Give JWT_SECRET and DEMO_PASSWORD random values of your own
sed -i.bak \
  -e "s|^JWT_SECRET=.*|JWT_SECRET=$(openssl rand -base64 48)|" \
  -e "s|^DEMO_PASSWORD=.*|DEMO_PASSWORD=$(openssl rand -hex 16)|" .env && rm .env.bak
npm run dev
```

`JWT_SECRET` signs the tokens: whoever knows it can sign in as anyone. The application refuses to start while it is missing or shorter than 32 bytes. Use a different value in each environment, and never commit it.

`DEMO_PASSWORD` is the password of the demo accounts, one of them an administrator. Leave it empty in production: they are then not created.

### Try it

```bash
. ./.env   # DEMO_PASSWORD, for the call below

# Login as admin (viewer@expressots.dev has the same password and no admin role)
curl -s -X POST http://localhost:3000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"admin@expressots.dev\",\"password\":\"$DEMO_PASSWORD\"}"

# Admin dashboard (requires admin role)
curl -s http://localhost:3000/api/admin/dashboard \
  -H 'Authorization: Bearer <accessToken>'

# Documents (requires documents:read permission)
curl -s http://localhost:3000/api/documents \
  -H 'Authorization: Bearer <accessToken>'
```

A login answers 200 with an `accessToken` that lasts 15 minutes. A wrong password answers 401, and so does an address without an account: the same answer, after the same work, so that a login does not tell who has an account. A body without an `email` or a `password` answers 400, before the application looks for a user.

The token says what it is for in its audience (`aud`), and `JwtAuthProvider` accepts only `access`. When you sign a token for something else, such as a password reset, give it another audience: it then answers 401 here.

## Tests

```bash
npm test
```

The tests make a random `JWT_SECRET` and `DEMO_PASSWORD` for each run.

Covers 401 (unauthenticated), 403 (wrong role or permission), and 200 (authorized) responses.
