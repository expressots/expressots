---
"@expressots/adapter-express": patch
---

`cloudflareAdapter()` and `awsLambdaAdapter()` keep the content type a handler sets for a string or a `Buffer`, and for JSON when it is a JSON type. `res.type("text/plain").send(text)` arrives as `text/plain`, and `res.type("application/problem+json").json(body)` as `application/problem+json`.

- Without a type, or with an empty one, `send()` of a string is `text/html`, as before. Of a list of types the first is sent.
- `json()` and `send()` of an object keep a JSON type only, such as `application/vnd.api+json`, with or without parameters. With any other type, or none, they send `application/json`, as before.
- `send()` of a `Buffer` without a type is `application/octet-stream`, as in Express.
- On AWS Lambda, strings and JSON are encoded as before, whatever type is set: as text, unless `binaryContentTypes` lists `text/html` for strings or `application/json` for JSON. A `Buffer` with a type follows `binaryContentTypes`, as before. A `Buffer` without a type goes out as text when its bytes are valid UTF-8, as before, and otherwise as base64, so that it arrives byte for byte.
