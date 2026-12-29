---
"@expressots/compat": major
"@expressots/core": patch
---

Views, sessions and static files of a v4 application do what their options say, and a setting that is missing is named at the start.

**The view debugger (`/__views`)**

- It is on when `NODE_ENV` is `development` by name, no longer when it is unset, `test` or any other name. `expressots dev` sets it. The one line that turns it on elsewhere: `await this.Middleware.render({ debug: true })`.
- It answers requests made on the same machine to a local name, such as `http://localhost:3000/__views`. For any other request, also one that a page of another website makes, the routes do not exist.
- Do not turn it on behind a proxy that others can reach: a request that a proxy on the same machine passes on can look like one made there.
- It runs after the application's own middleware, so what that asks of a request holds here too. With `static({ spa: true })`, `/__views` is the debugger's while it is on.
- It names views from their folder, as `render()` takes them, and shows of the configuration the engine and the folders.

**`render()` of the render service**

- The view is always a file inside `viewsDir`, for ejs, pug, Handlebars and React, also once symbolic links are followed. Another name is refused with an error that says so. The one line for views kept elsewhere is their folder in the list: `render({ viewsDir: ["views", "../shared"] })`.
- pug, Handlebars and React look in every folder of that list. Only ejs did.
- Partials, layouts and includes work as before. So do `res.render()` and `@Render`, which use the view lookup of Express.
- The page of the React adapter writes the view name into its script as a JavaScript string, whatever characters it has.

**`session()`**

- The types `cookie` and `store` refuse the start with EXP4023 when the secret is missing or blank, alone, in a list or in `keys`. The message names the option and the fix.
- The type `cookie` uses every secret of a list, in its order: the first signs, all are accepted. Only the first was used, so a new secret ended all sessions. Now `secret: [newSecret, oldSecret]` keeps them.

**`static()`**

- `headers` and `cacheControl` are sent. They had no effect; remove them if you do not want them.
- A header that cannot be sent, such as one whose variable is not set, is named at the start with EXP4006.
- An error in `options.setHeaders` is logged, and the application goes on. That file is not sent.
- `directoryListing` is marked as deprecated: it never had an effect, and has none now.
