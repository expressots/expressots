---
"@expressots/micro": minor
"@expressots/core": minor
"@expressots/cli": minor
---

What a handler returns, in `micro()` and in `createApp()` from `@expressots/core/next`:

- **Changed: a returned string is sent as `text/plain; charset=utf-8`**, not `text/html`: a string that quotes the request could run a script in a browser. To send HTML, return `new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } })`.
- **A route's `status` holds for everything it returns but a `Response`**, which has its own. A string and an empty result ignored it: `status: 201` answered 200 and 204. Bytes, a `Blob` or a stream under a `status` were sent as JSON; they are now the body. With no `status`: 200, or 204 when nothing is returned.

`expressots upgrade` reports a route that returns a string (`string-html`), and no longer reports `status-default` for a v4 `@Post` that returns a string or nothing, whose 201 now carries over. `expressots new --target cloudflare` describes strings as text in its `AGENTS.md`.
