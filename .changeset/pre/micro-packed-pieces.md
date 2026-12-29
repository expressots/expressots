---
"@expressots/micro": patch
---

On Node, a body that comes in many small pieces takes less memory in `request.text()`, `json()`, `arrayBuffer()`, `blob()`, `formData()` and `clone()`: about that of its bytes, as in `ctx.body()`, where each piece took about 220 bytes more. A handler that reads `request.body` as a stream gets what arrived together as one piece, and still gets it at once.
