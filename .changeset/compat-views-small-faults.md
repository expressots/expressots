---
"@expressots/compat": patch
---

- Handlebars: the partials are read when the application starts. Before, the first `render()` of the render service could miss them.
- `cache: "auto"` caches the views of the render service in production, as it says. It never did with EJS.
- A changed React view shows outside production without a restart. In a CommonJS project, so does a component that it loads, when `chokidar` is installed.
- `renderStream()` of the React adapter: a page that fails before it is piped ends its answer too.
- The detection of the engine passes over Vue and Svelte, which have no engine, when it finds another one, and says so. When it finds no other, the start fails as before, and the error names the engines there are.
- `streaming`, `preload` and `layoutsDir` have no effect. A warning at the start says so when one is turned on.
