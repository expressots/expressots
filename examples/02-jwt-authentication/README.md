# 02-jwt-authentication

Register and sign in with a password, and get a JWT that says who is calling.

## Run

Node.js 22.9.0 or newer.

```bash
npm install
cp .env.example .env
# Give JWT_SECRET and DEMO_PASSWORD random values of your own
sed -i.bak \
  -e "s|^JWT_SECRET=.*|JWT_SECRET=$(openssl rand -base64 48)|" \
  -e "s|^DEMO_PASSWORD=.*|DEMO_PASSWORD=$(openssl rand -hex 16)|" .env && rm .env.bak
npm run dev
```

`JWT_SECRET` signs the tokens: whoever knows it can sign in as anyone. The application refuses to start while it is missing or shorter than 32 characters. Use a different value in each environment, and never commit it.

`DEMO_PASSWORD` is the password of the demo account. Leave it empty in production: that account is then not created.

## Try it

```bash
set -a; . ./.env; set +a   # DEMO_PASSWORD, for the call below

# 200, {"accessToken":"…"}
curl -s -X POST http://localhost:3000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"demo@expressots.dev\",\"password\":\"$DEMO_PASSWORD\"}"

# 200, the account: put the accessToken in place of <accessToken>
curl -s http://localhost:3000/api/users/me \
  -H 'Authorization: Bearer <accessToken>'

# 401 without a token
curl -i http://localhost:3000/api/users/me

# 201, a new account
curl -i -X POST http://localhost:3000/api/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"email":"me@example.com","password":"a password of my own"}'
```

## What it protects

- **Every route needs a caller**, unless it is marked `public: true`.
- **A token lasts 15 minutes** and is accepted only with the algorithm HS256 and the audience `access`. When you sign a token for something else, such as a password reset, give it another audience: it then answers 401 here.
- **A login does not tell who has an account.** A wrong password and an unknown address get the same 401, after the same work. Registering an address that is taken answers 409, which does tell: hiding that needs a confirmation by email.
- **A new account needs an email address** of at most 254 characters, **and a password** of 12 to 128. `Me@example.com` and `me@example.com` are one account.
- **Passwords are stored as scrypt hashes**, each with its own salt. Node.js computes them on other threads, so other requests do not wait.
- **20 requests a minute** for each client to `login`, and as many to `register`. After that they answer 429. Behind a proxy, set `trustProxy` in `src/main.ts`, `serve(app, { port, trustProxy: 1 })` (how many proxies), or all visitors share one limit.

## Files

| File                            | What it does                                                 |
| ------------------------------- | ------------------------------------------------------------ |
| `src/env.ts`                    | Checks the environment at the start                          |
| `src/auth/jwt.authenticator.ts` | Signs the tokens, and finds the caller of a request          |
| `src/auth/auth.controller.ts`   | `register` and `login`                                       |
| `src/auth/password.ts`          | Hashes a password, and compares one with a hash              |
| `src/users/user.controller.ts`  | `/users/me`, a route that needs a caller                     |
| `src/users/user.repository.ts`  | The accounts, in memory: gone after a restart                |
| `src/app.ts`                    | Names the authenticator, and closes every route with a guard |

## Tests

```bash
npm test
```

They make a random `JWT_SECRET` and `DEMO_PASSWORD` for each run. `npm run check` checks the wiring without a server, with the values in `.env`.

## Next

- Documentation: [guards](https://doc.expresso-ts.com/docs/v5-preview/guards), [environment](https://doc.expresso-ts.com/docs/v5-preview/environment), [middleware](https://doc.expresso-ts.com/docs/v5-preview/middleware)
- [03-authorization-rbac](../03-authorization-rbac/): what a caller may do
- [16-oauth-sign-in](../16-oauth-sign-in/): sign in with Google or GitHub
