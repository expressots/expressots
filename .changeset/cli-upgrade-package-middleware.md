---
"@expressots/cli": patch
---

`expressots upgrade`, on middleware and tests:

- Middleware of a package it does not know, as `doorman()`, counts as possible authentication, like code of the project it cannot read: no route behind it is written `public: true`, and without an `Authenticator` those routes stay on v4. Packages that ask nobody who they are, such as `compression`, `morgan`, `helmet`, `cors`, `cookie-parser`, `body-parser`, `multer` and `express-rate-limit`, stay as they were. The finding says why, and what to do if the middleware refuses nobody.
- Middleware accepted with `--without` gets one `middleware-dropped` finding, not two. Without an `Authenticator` it names the routes that stay on v4 for it, and no longer says that they are open.
- `setupAuthorizationForExpress(container, undefined, …)` is no unknown option.
- `v4-test` says to set the variables of tests at the top of `jest.config.ts`, as the v5 template does. It works for both halves. A `setupFiles` file is named where the config is JSON or Vitest's.
