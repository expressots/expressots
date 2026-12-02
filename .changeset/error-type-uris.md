---
"@expressots/core": minor
"@expressots/adapter-express": minor
---

Error responses name a problem type the project can publish a page for.

The `type` member of an error response pointed at `expressots.dev` (27
places) and `expressots.com` (4). The project owns neither domain, and neither
answers. Every type now lives under the documentation site:
`https://doc.expresso-ts.com/docs/errors/<name>`.

- **A value changes.** A client that compares `type` against the old address
  has to compare against the new one. The names after `/errors/` are the same,
  with one exception: validation responses in the `rfc7807` format used
  `…/errors/validation` and now use `…/errors/validation-failed`, like every
  other validation error.
- An `AppError` created with a status code that has no page of its own (402,
  418, 429, 503 and the like) used to get `…/errors/<status>`. It now gets
  `about:blank`, which is what RFC 9457 names for a problem that says no more
  than its status code, and which is never a dead link. Statuses 400, 401,
  403, 404, 409, 415, 422 and 500 get their named type.
- `errorTypeUri(name)`, `errorTypeUriForStatus(status)`, `ERROR_TYPE_BASE_URI`
  and `ERROR_TYPE_BLANK` are exported from `@expressots/core`, for a filter or
  handler that builds its own problem document.

A type passed explicitly (`new AppError(message, status, service, { type })`)
is sent unchanged.
