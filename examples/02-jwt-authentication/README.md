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

A login answers 200 with an `accessToken` that lasts 15 minutes. A wrong password answers 401, and so does an address without an account: the same answer, after the same work, so that a login does not tell who has an account. A body without an `email` or a `password` answers 400, before the application looks for a user.

`POST /api/auth/register` takes the same body. An address that is taken answers 409, which tells who has an account: hiding that needs a confirmation by email.

The token says what it is for in its audience (`aud`), and `JwtAuthProvider` accepts only `access`. When you sign a token for something else, such as a password reset, give it another audience: it then answers 401 here.

## Tests

```bash
npm test
```

The tests make a random `JWT_SECRET` and `DEMO_PASSWORD` for each run.
