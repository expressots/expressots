# 02-jwt-authentication

JWT authentication with `AuthProvider`, `Principal`, login/register, and `@RequireAuthentication`.

## Documentation

- [Authentication guide](https://doc.expresso-ts.com/docs/guides/authentication)
- [Guards](https://doc.expresso-ts.com/docs/features/guards)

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

`DEMO_PASSWORD` is the password of the demo account. Leave it empty in production: that account is then not created.

### Try it

```bash
. ./.env   # DEMO_PASSWORD, for the call below

# Login as the demo user
curl -s -X POST http://localhost:3000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"demo@expressots.dev\",\"password\":\"$DEMO_PASSWORD\"}"

# Use the accessToken from the response
curl -s http://localhost:3000/api/users/me \
  -H 'Authorization: Bearer <accessToken>'
```

Each token says what it is for in its audience (`aud`): `JwtAuthProvider` accepts only `access`, so the `refreshToken`, which lives longer, answers 401 here. This example has no route that takes a refresh token. When you add one, verify with `audience: "refresh"` there.

## Tests

```bash
npm test
```

The tests make a random `JWT_SECRET` and `DEMO_PASSWORD` for each run.
