---
"@expressots/core": patch
---

Views, sessions and static files do what their options say, and a setting that is missing is named at the start.

**`session()`**

- The types `cookie` and `store` refuse the start with EXP4023 when there is no secret to sign with: it is missing, blank, an empty list, or the first entry of the list is blank, in `secret` or in `keys`. The message names the option and the fix.
- The type `store` still starts when `secret` is left out (`undefined`): express-session then signs with the secret of cookie-parser. A warning at every start names EXP4023 and the fix, `secret` in `session()`.
- An entry further on in the list that is blank is not used. A warning at every start names it.
- **The list in `secret` now has an effect for the type `cookie`:** the first secret signs, all are accepted. Only the first was used, so a new secret ended all sessions. Now `secret: [newSecret, oldSecret]` keeps them.

**`static()`**

- **`headers` now has an effect:** each header is sent with every file and with the page of SPA mode. Remove those you do not want.
- **`cacheControl` now has an effect:** it is sent with every file, in place of the value `maxAge` gives. The page of SPA mode for other routes keeps its own.
- A header that cannot be sent, such as one whose variable is not set, is left out, and a warning at every start names it (EXP4006).
- An error in `options.setHeaders` is logged, and the application goes on. That file is not sent.
- The description of `directoryListing` says that it has no effect.

**`render()` of the render service**

- **Every folder of a list in `viewsDir` now has an effect** for pug, Handlebars and React, as for ejs. They looked in the first folder only. The first folder that has the view still wins.
- React finds its views in a `viewsDir` that is a relative path, such as `views`.
- The page of the React adapter writes the view name and data into its script as JavaScript values, whatever characters they have. Data that is `undefined` no longer fails.

**The view debugger (`/__views`)**

- It lists the views of every folder of `viewsDir`, and previews views in those folders only.
- When nothing asked for it, it answers only requests made on the same machine, such as `http://localhost:3000/__views`. That is when `debug` is not set and `NODE_ENV` is neither `development`, `test` nor `production`. A line at the start says so.
- To open it for others, set `render({ debug: true })`. To turn it off, set `render({ debug: false })` or `NODE_ENV=production`.
- With `NODE_ENV=development` or `test`, with `debug: true`, or after `enableViewDebugger()`, it answers as before.
