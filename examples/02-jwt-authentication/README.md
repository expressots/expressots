# 02-jwt-authentication

JWT authentication with `AuthProvider`, `Principal`, login/register, and `@RequireAuthentication`.

## Documentation

- [Authentication guide](https://doc.expresso-ts.com/docs/guides/authentication)
- [Guards](https://doc.expresso-ts.com/docs/features/guards)

## Quick start

```bash
npm install
cp .env.example .env
# Give JWT_SECRET a random value of your own
sed -i.bak "s|^JWT_SECRET=.*|JWT_SECRET=$(openssl rand -base64 48)|" .env && rm .env.bak
npm run dev
```

`JWT_SECRET` signs the tokens: whoever knows it can sign in as anyone. The application refuses to start while it is missing or shorter than 32 bytes. Use a different value in each environment, and never commit it.

### Try it

```bash
# Login (seed user: demo@expressots.dev / password123)
curl -s -X POST http://localhost:3000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"demo@expressots.dev","password":"password123"}'

# Use the accessToken from the response
curl -s http://localhost:3000/api/users/me \
  -H 'Authorization: Bearer <accessToken>'
```

## Tests

```bash
npm test
```

The tests make a random `JWT_SECRET` for each run.
