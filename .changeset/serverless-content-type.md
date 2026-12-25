---
"@expressots/adapter-express": patch
---

`cloudflareAdapter()` and `awsLambdaAdapter()` keep the content type a handler sets. `res.type("text/plain").send(text)` arrives as `text/plain`, and `res.type("application/problem+json").json(body)` as `application/problem+json`.

- Without a type, or with an empty one, `send()` of a string is `text/html` and JSON is `application/json`, as before. Of a list of types the first is sent.
- `send()` of a `Buffer` without a type is `application/octet-stream`, as in Express. On AWS Lambda it goes out as base64, so it arrives byte for byte.
