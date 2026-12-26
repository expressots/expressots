---
"@expressots/core": patch
"@expressots/adapter-express": patch
---

A v4 application with `"type": "module"` loads its optional packages. An ES module application whose `this.Middleware.security()` or preset had no effect now sends helmet's headers, applies its CORS settings and applies its rate limit. `parse()` with cookies, `compress()`, `session()`, `logger()`, `@FileUpload` and `render()` work there too. Before, each package was reported as not installed, and an upload was answered with 500.

Check after the update of an ES module application:

- The Content-Security-Policy that helmet sends, on pages with inline scripts or with scripts, styles or images from other origins.
- The allowed CORS origins. Before, the application sent no CORS headers, so browsers let no other origin read its answers. Without a `cors` setting of your own, `security()` and its presets allow every origin, except `"strict"`, which allows none. Set `cors: { origin: [...] }` to name yours.
- The rate limit. Requests over it are answered with 429.

CommonJS applications find the same packages in the same folders as before. In both kinds, `EXP4011` and "not installed" now appear only when a package is missing. A package that is installed but fails while it loads is named with its error.
