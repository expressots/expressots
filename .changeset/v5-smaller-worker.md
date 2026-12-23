---
"@expressots/core": patch
"@expressots/micro": patch
---

A Worker on `@expressots/core/next` or `@expressots/micro` is smaller, and does less for each request once bundled. Three routes on the v5 API take 16.23 KiB gzip as Wrangler builds them (16.89 before) and 12.40 KiB minified (12.96 before); the same routes on `micro()` alone take 7.78 KiB (8.14 before). The API, the error codes with their `requestedBy`, `why` and `fix`, and the answers are as they were.

- `describe()` now shows a guard or interceptor whose class has no name as `(anonymous)`, as it does for a provider. It was an empty string.
