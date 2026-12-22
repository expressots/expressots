---
"@expressots/micro": minor
---

`serve(app, { fallback })` from `@expressots/micro/node` hands every request no route matches to a Node request listener, such as an Express application, instead of answering 404. A v4 application can then run behind a v5 one in one process, on one port, while its routes move over. `toNodeHandler()` takes the option too. Without it, nothing changes.

- The fallback gets Node's own request and response, with the body unread. The application's middleware runs first and may answer; middleware that reads the body of a request it then lets through gets a 500 that says what to change.
- The application keeps everything its routes match: any case, a trailing slash, encoded characters, HEAD where there is a GET route, and OPTIONS on a route's path. A target Express could read as another path (dot segments, a backslash, a raw `#`, two slashes at the end) is answered with the 404, so it cannot reach an old, perhaps unguarded, copy of a route that has moved.
- A fallback that throws, or returns a promise that rejects, before it answers gets a 500 problem document, as a handler does.
- With a fallback, Studio records the requests the application's routes answer.

A matched route costs what it did (29 µs of CPU for a GET, 38 µs for a JSON POST), and handing a request over costs about 8 µs on top of Express's own 96 µs. The Worker bundle does not grow.
