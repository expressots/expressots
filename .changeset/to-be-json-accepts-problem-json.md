---
"@expressots/core": patch
---

`expect(response).toBeJSON()` passes for `application/problem+json`.

The matcher required the content type to contain `application/json`, so an
error response sent as a problem document failed it although its body is JSON.
It now accepts `application/json` and any media type with the `+json` suffix.
