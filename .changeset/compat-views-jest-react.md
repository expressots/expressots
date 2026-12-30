---
"@expressots/compat": patch
---

- An application with views runs under Jest without `NODE_OPTIONS=--experimental-vm-modules`.
- React components render through `@Render()` and `res.render()`. A component gets the data of the call only, without `app.locals` and `res.locals`, because the page carries that data to the browser.
- `renderStream()` with React sends the page. Before, it ended the process. When a component throws, the error is logged and the connection is closed; when it throws inside `<Suspense>`, the rest of the page is sent.
