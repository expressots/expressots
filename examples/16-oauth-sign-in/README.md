# 16 - OAuth sign-in

Sign in with Google and GitHub on the ExpressoTS **v5 preview**, with [`@expressots/auth`](../../packages/auth/README.md).

## Run it

1. Register an application with [Google](https://console.cloud.google.com/apis/credentials) and [GitHub](https://github.com/settings/developers). The callback URLs are `http://localhost:3000/api/auth/google/callback` and `http://localhost:3000/api/auth/github/callback`.
2. `cp .env.example .env`, and fill it in. The application does not start with a value missing, and says which.
3. `npm install && npm run dev`, then open <http://localhost:3000/api> in Chrome or Firefox.

`npm test` runs the flow with GitHub's answers written in the test: no account needed.

## What happens

1. The link opens `GET /api/auth/github`. It sets a signed cookie that lasts ten minutes, and sends the browser to GitHub.
2. GitHub sends the browser back to `/api/auth/github/callback`. The package checks the cookie, exchanges the code, and asks GitHub who the user is.
3. `src/auth/account.sign-in.ts` finds or creates the application's user, and says what the session holds.
4. The session is a signed cookie. On every later request, `auth.authenticator` reads it, and the handler gets `principal.details`.

| File                          | What it does                                             |
| ----------------------------- | -------------------------------------------------------- |
| `src/auth/auth.ts`            | The providers and their settings                         |
| `src/auth/account.sign-in.ts` | From a provider's profile to the application's user      |
| `src/app.ts`                  | Adds the routes and the authenticator; denies by default |
| `src/users/me.controller.ts`  | Reads the signed-in user                                 |
