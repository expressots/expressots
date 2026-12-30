---
"@expressots/adapter-express": patch
---

- A handler that calls `res.render()` and returns without waiting is answered with the view. Before, a GET got a 404, and the late view then ended the process.
- An error of that view (a missing file, a template that throws) reaches the error handler of the application once and is answered with 500. So does an error of a view of `@Render()`.
- A view that comes after the request was answered is not sent, and logged as a warning. It no longer ends the process.
- `@Render()` leaves alone an answer that the handler has sent itself, such as a redirect.
- `res.render()` with a callback of your own is unchanged.
