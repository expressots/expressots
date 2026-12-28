# 16-oauth-sign-in

Sign in with Google and GitHub, with [`@expressots/auth`](../../packages/auth/README.md).

That package is **not on npm yet**: `package.json` asks for `workspace:*`, the one in this checkout, and `npm install` in this folder stops there. Run the example as below.

## Run

Node.js 22.9.0 or newer.

1. Register an application with [Google](https://console.cloud.google.com/apis/credentials) and [GitHub](https://github.com/settings/developers). The callback URLs are `http://localhost:3000/api/auth/google/callback` and `http://localhost:3000/api/auth/github/callback`.
2. In the root of the checkout, copy this folder out of it and install the copy with your build of the packages:

    ```bash
    pnpm install
    cp -r examples/16-oauth-sign-in ../oauth-sign-in
    pnpm pack:local --link ../oauth-sign-in
    cd ../oauth-sign-in
    ```

3. `cp .env.example .env`, and fill it in. The application does not start with a value missing, and says which.
4. `npm run dev`, then open <http://localhost:3000/api> in Chrome or Firefox.

## Try it

```bash
curl -i localhost:3000/api                    # 200: the page with the links
curl -i localhost:3000/api/me                 # 401: nobody has signed in
curl -i localhost:3000/api/auth/github        # 303: to GitHub, with the signed cookie
```

The sign-in itself needs a browser: follow a link on the page, and `/api/me` answers with your user.

## How it works

1. The link opens `GET /api/auth/github`. It sets a signed cookie that lasts ten minutes, and sends the browser to GitHub.
2. GitHub sends the browser back to `/api/auth/github/callback`. The package checks the cookie, exchanges the code, and asks GitHub who the user is.
3. `src/auth/account.sign-in.ts` finds or creates the application's user, and says what the session holds.
4. The session is a signed cookie. On every later request, `src/auth/account.authenticator.ts` reads it and looks the user up, and the handler gets `principal.details`. A cookie whose user is gone is a 401: the users are in memory, so everybody signs in again after a restart.

`src/app.ts` limits the sign-in's routes, `/api/auth/*`, to 100 requests a minute for each client and answers 429 past that; behind a proxy, set `trustProxy` in `serve()` (`src/main.ts`) to the number of proxies, or all your users share one limit.

## Files

| File                                | What it does                                                             |
| ----------------------------------- | ------------------------------------------------------------------------ |
| `src/auth/auth.ts`                  | The providers and their settings                                         |
| `src/auth/account.sign-in.ts`       | From a provider's profile to the application's user                      |
| `src/auth/account.authenticator.ts` | From the session cookie to the caller, while the user exists             |
| `src/app.ts`                        | Adds the routes, the authenticator and the rate limit; denies by default |
| `src/users/me.controller.ts`        | Reads the signed-in user                                                 |

## Tests

`npm test` runs the flow with GitHub's answers written in the test: no account needed.

## Next

- [Sign-in](https://doc.expresso-ts.com/docs/v5-preview/sign-in)
- [Guards](https://doc.expresso-ts.com/docs/v5-preview/guards)
