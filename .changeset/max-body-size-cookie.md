---
"@expressots/core": minor
"@expressots/micro": minor
---

A body limit for one route, and `cookie()`, in `@expressots/core/next`.

- **`maxBodySize` on a route**, `@POST("/avatar", { maxBodySize: 5 * 1024 * 1024 })` or in `defineController()`, replaces the application's limit, larger or smaller. Guards still run before the body is read, and a declared length over the limit is refused before a byte is. A value that is not a whole number of bytes above 0 stops the start with EXP4006. `describe()` lists it.
- **`ctx.maxBodySize`** in `micro()` is the limit `ctx.body()` applies, and a middleware or handler can set it before the body is read. A body that a middleware read earlier is held to a smaller limit set later.
- **The application's `maxBodySize` is checked too**, in `createApp()` and `micro()`: NaN, which `Number()` of an unset variable gives, a negative, a fractional or an infinite number stops the start with EXP4006. Before, NaN and negative numbers read bodies of any size. `0` still means no limit. On `ctx.maxBodySize` such a value is answered with 500, and the body is not read.
- **`cookie(name, value, options?)`** returns the text of one `Set-Cookie` header: `HttpOnly`, `Secure`, `SameSite=Lax` and `Path=/` unless told otherwise, the value encoded so that `cookies` reads it back. What a browser would drop in silence is refused with its fix. It does not sign or encrypt. An application that does not import it carries none of it.
