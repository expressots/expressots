---
"@expressots/micro": major
---

Requests are read, and answers named, more exactly. The first two points can break an application:

- The method is taken as it is sent: `patch` is not `PATCH`. `fetch()` upper-cases `get`, `post`, `put`, `delete`, `head` and `options` itself.
- `ctx.query` and a form's fields take any name as a plain name, also `constructor` and `__proto__`. The object has no prototype: write `"page" in query` or `Object.hasOwn(query, "page")`, not `query.hasOwnProperty("page")`. In a test, `toEqual` compares it with `{ page: "1" }`; `toStrictEqual` tells the two apart.
- A malformed multipart body is answered with 400, not 500.
- Bytes, a stream and a `Blob` without a type are sent as `application/octet-stream`. A `Blob` or `File` with a type keeps it; the README says how to send back a file someone uploaded.
