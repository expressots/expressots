# @expressots/auth

Sign in with Google, GitHub or any OpenID Connect provider, for ExpressoTS 5. It runs on Node and on Workers, on Web Crypto and `fetch`, with no dependency of its own.

```bash
npm install @expressots/auth
```

It needs a core at least as new as itself. On an older one npm stops with `ERESOLVE`; this updates both:

```bash
npm install @expressots/auth @expressots/core@latest @expressots/micro@latest
```

## Sign in with Google

```ts
import { createAuth, google } from "@expressots/auth";
import { createApp, requireAuth } from "@expressots/core";

const auth = createAuth({
  origin: process.env.APP_ORIGIN, // "https://app.example.com", with no path
  secret: process.env.AUTH_SECRET, // openssl rand -hex 32, its own for each deployment
  providers: [
    google({
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    }),
  ],
});

export const app = createApp([AppModule, auth.module], {
  authenticate: auth.authenticator,
  guards: [requireAuth()], // every route needs a caller unless it is public
});
```

Link to `/auth/google`, or `/auth/google?returnTo=/home`. A route then reads who signed in:

```ts
import type { Profile } from "@expressots/auth";
import { GET, requireAuth, type Principal } from "@expressots/core";

// in a controller:
@GET("/me", { guards: [requireAuth<Profile>()] })
me({ principal }: { principal: Principal<Profile> }): Profile {
  return principal.details; // { id: "google:1234", provider, subject, name, email, emailVerified }
}
```

| Route                           | What it does                                                     |
| ------------------------------- | ---------------------------------------------------------------- |
| `GET /auth/<provider>`          | Sends the browser to the provider. `?returnTo=/path` for after   |
| `GET /auth/<provider>/callback` | Register this URL with the provider, with `createApp()`'s prefix |
| `POST /auth/logout`             | Forgets the session: 204, or a redirect with `?returnTo=/path`   |

## Providers

- `google({ clientId, clientSecret })`
- `github({ clientId, clientSecret })`
- `oidc({ id, issuer, clientId, clientSecret })`: Keycloak, Auth0, Entra ID and others. `issuer` is written exactly as in the provider's `/.well-known/openid-configuration`.

Each takes `scopes`, and `params` for extra authorize parameters such as `{ prompt: "select_account" }`. A provider is data (`Provider`), so you can write one for an OAuth service with an API of its own: `id`, `endpoints` and `user(get)`, which returns values and no promises.

## Your own users, roles and sessions

`onSignIn` names a class that turns the provider's profile into your user. It can `inject()`.

```ts
import type { Profile, SignInHandler } from "@expressots/auth";
import { inject, provideSingleton, type Identity } from "@expressots/core";

@provideSingleton()
export class AccountSignInHandler implements SignInHandler<Account> {
  private readonly users = inject(UserRepository);

  async handle(profile: Profile): Promise<Identity<Account> | undefined> {
    const user = await this.users.findByAccount(profile.id); // never by email
    if (!user) return undefined; // 403
    return { details: { userId: user.id }, roles: user.roles };
  }
}

createAuth({ ..., onSignIn: AccountSignInHandler });
```

What it returns is kept in the session cookie, so `await` all that goes into `details` and `roles`: a promise in them is refused (EXP4016). Return a `Response` instead to start a session of your own, and give `createApp()` your own authenticator. The second argument holds `claims` (all the provider said), `request` and `env`.

| Option          | Default          |                                                                       |
| --------------- | ---------------- | --------------------------------------------------------------------- |
| `sessionMaxAge` | 28800 (8 hours)  | Seconds until the user signs in again                                 |
| `errorPath`     | problem document | A page for failed sign-ins, e.g. `"/login"`: it gets `?error=EXP2007` |

## On Workers

Read the settings from the runtime: `import { env } from "cloudflare:workers"`, then `secret: env.AUTH_SECRET`. No `nodejs_compat` is needed.

## What it checks

- **State** is random, in a signed `__Host-` cookie (`HttpOnly`, `Secure`, `SameSite=Lax`), bound to the browser, the provider and `origin`. It lasts ten minutes, and its callback deletes it. Each tab has its own.
- **PKCE** (S256) on every sign-in.
- **ID tokens:** signature against the provider's keys (RS256 or ES256 only), issuer, audience, expiry, issue time and nonce. Keys are kept for ten minutes, and fetched again for a key not seen before.
- **Discovery:** the document's issuer is the one you configured, and its endpoints are https.
- **Accounts:** `profile.id` is `"<provider>:<subject>"`. Two providers can report the same email for different people.
- **Redirects** go only to paths of `origin`. The callback URL comes from `origin`, never from the request's `Host`.
- **Secrets** have no default. One that is missing stops the start.
- **Errors** and logs never repeat what a provider sent, nor the callback's query. What your `onSignIn` throws is logged whole, so keep `request.url`, which holds the code, out of its errors. An answer over 1 MiB, or later than ten seconds, is refused.

## Know before you use it

**Who gets in**

- Without `onSignIn`, **every account of a provider is accepted**: anyone with a Google account can sign in. Refuse the others in `onSignIn`.
- Google's `params: { hd: "example.com" }` only changes the page Google shows. To admit one organization, check `claims.hd === "example.com"` in `onSignIn`.
- Before you match an account by email, check `profile.emailVerified`. Better, match by `profile.id`.

**Sessions**

- The session is in the cookie, not on the server. Logging out deletes it from that browser and **does not revoke it**: a copied cookie works until it expires, and roles are as they were at sign-in. Keep `sessionMaxAge` short, or start your own session in `onSignIn`, if you must revoke at once.
- A sign-in is used once in that its cookie is deleted. Nothing is kept on the server, so for a copied cookie the provider, which takes each code once, is what stops a second use.
- When `onSignIn` refuses an account, the session this browser had before ends too.
- The cookie is signed, not encrypted: the user can read it.

**The secret**

- Use **one secret per deployment**. `origin` is signed too, so a cookie from staging is refused in production even with the same secret, but whoever learns a shared secret can sign for both.
- To change it without signing everyone out, list both: `secret: [process.env.AUTH_SECRET, process.env.AUTH_SECRET_OLD]`. The first signs, any verifies. Remove the old one after `sessionMaxAge`. If the secret leaked, replace it at once instead.

**Other sites**

- `SameSite=Lax` keeps other sites from sending the cookie with a POST, so change data only in POST, PUT, PATCH and DELETE routes. It does **not** stop your sibling subdomains: `blog.example.com` is the same site as `app.example.com`. If you do not trust one, check the `Origin` header on those routes.
- Limit the rate of `/auth/*`: this package does not. See below.

## Limit the rate of sign-ins

`rateLimit()` counts requests for each client, 100 a minute, before anything of a sign-in runs. On Node:

```ts
import { rateLimit, serve } from "@expressots/micro/node";

const limit = rateLimit();

export const app = createApp([AppModule, auth.module], {
  authenticate: auth.authenticator,
  guards: [requireAuth()],
  middleware: [
    (request, ctx, next) =>
      /^\/auth\//i.test(ctx.url.pathname) ? limit(request, ctx, next) : next(),
  ],
});

await serve(app, { port: 3000, trustProxy: 1 }); // the number of proxies in front; without one, false
```

- Keep the `i`: routes match in any case, so a test for `/auth/` alone lets `/AUTH/google` through. With `createApp()`'s `prefix: "/api"`, write `/^\/api\/auth\//i`.
- Behind a proxy without `trustProxy`, all your users share one limit. Each process counts for itself. More in [`@expressots/micro`'s README](https://github.com/expressots/expressots/tree/main/packages/micro#rate-limit).
- On Workers, use Cloudflare's rate limiting rules on `/auth/*`.

**Limits**

- Cookies are `Secure` on localhost too. Chrome and Firefox accept that over http; Safari does not.
- The provider's access token is not kept or handed out: this package signs users in, and does not call APIs for them.
- An OpenID Connect profile comes from the ID token alone. A provider that puts the email only in its userinfo endpoint gives none.
- `createAuth()` reads its options when it is called. In tests, set the environment before the application is imported (Jest's `setupFiles`).

## Errors

| Code    | Status | Meaning                                                                      | Fix                                                    |
| ------- | ------ | ---------------------------------------------------------------------------- | ------------------------------------------------------ |
| EXP1011 | start  | A setting is missing or cannot be used                                       | The message names each one                             |
| EXP1011 | 500    | `onSignIn` returned a session over 4096 bytes; the log names the code        | Return less in `details`, such as only the user's id   |
| EXP2007 | 400    | The sign-in expired, was cancelled, or began in another browser              | Sign in again, at `origin`                             |
| EXP2007 | 403    | `onSignIn` refused the account, or another site tried to log out             |                                                        |
| EXP2008 | 502    | The provider did not answer, refused the application, or its token was wrong | `detail` says what to check; the log has the same line |
| EXP4016 | 500    | `onSignIn` or `user()` gave a promise in a field, or `onSignIn` no caller    | `await` what the log names; the answer says EXP2002    |

A whole application: [`examples/16-oauth-sign-in`](https://github.com/expressots/expressots/tree/main/examples/16-oauth-sign-in).

## Credit

The provider endpoints and the PKCE helper come from [flaviomartil](https://github.com/flaviomartil)'s pull request [#1062](https://github.com/expressots/expressots/pull/1062).

## License

MIT
