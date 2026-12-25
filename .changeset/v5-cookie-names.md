---
"@expressots/core": patch
---

v5's `cookies` reads each cookie's name exactly as the browser sent it. Only the `;` and the spaces after it separate two cookies, as RFC 6265 writes them; any other space is part of the name.
