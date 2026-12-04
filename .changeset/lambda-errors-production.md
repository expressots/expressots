---
"@expressots/core": patch
"@expressots/adapter-express": patch
---

An AWS Lambda function with no `NODE_ENV` answers errors as production, as a Cloudflare Worker does since the previous fix. Lambda does not set `NODE_ENV`, so a `micro()` application behind `awsLambdaAdapter` sent an unexpected error's message, and with no error handler its stack trace, to the client. `isProductionEnvironment()` now treats a runtime with `AWS_LAMBDA_FUNCTION_NAME` set as production when `NODE_ENV` is not set.

The adapter's own fallback for an error nothing else answered sent the error's message as `{ error }`. It now sends `{ "error": "Internal Server Error" }`, as the Cloudflare and Vercel adapters do, and the message goes to the log.
