---
"@expressots/micro": minor
"@expressots/core": minor
---

`@expressots/micro/middleware` is a new entry with `cors()` and `secureHeaders()`, for `micro()` and for `createApp()` in `@expressots/core/next`: `import { cors, secureHeaders } from "@expressots/micro/middleware"`. An application that does not import the entry carries none of it.

- **`cors({ origin })`** answers preflight requests itself, with a fixed list of methods and headers and a `max-age` of 600 seconds. `origin` is required: `"*"` has to be written, and `credentials: true` needs named origins.
- **`secureHeaders()`** sends `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: no-referrer` and `Cross-Origin-Resource-Policy: same-origin`. helmet's other headers, `Strict-Transport-Security` and `Content-Security-Policy` among them, are sent when given a value; `false` leaves one out.
- Both cover errors, refusals and 404s, as any middleware does, and build their headers once, when they are called.
- A wrong option stops the start with a new code, EXP4006, and its fix.
