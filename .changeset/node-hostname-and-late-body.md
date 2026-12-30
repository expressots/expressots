---
"@expressots/micro": patch
---

`serve({ hostname })` with a name no address is found for rejects with `EXP4006`: it names the option and what to give, where Node's `getaddrinfo ENOTFOUND` did not. Code that compared `error.code` with `"ENOTFOUND"` or `"EAI_AGAIN"` compares it with `"EXP4006"` now.

A read of the body in `waitUntil()` settles on Node also when the handler had answered before the body came and the client then left: it rejects, as it does before the answer.
