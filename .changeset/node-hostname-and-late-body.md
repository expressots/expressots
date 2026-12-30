---
"@expressots/micro": patch
---

`serve({ hostname })` with a name no address is found for, or with the address of another machine, rejects with `EXP4006`: it names the option and what to give, where Node's `getaddrinfo ENOTFOUND` and `listen EADDRNOTAVAIL` did not. Code that compared `error.code` with `"ENOTFOUND"`, `"EAI_AGAIN"` or `"EADDRNOTAVAIL"` compares it with `"EXP4006"` now.

A read of the body in `waitUntil()` settles on Node also when the handler had answered before the body came and the client then left: it rejects, as it does before the answer.

A body that is first read after the answer is given whole on Node, or the read rejects and says why. It could give an empty text, or the end of the body as if that were all of it: a body that nothing has begun to read is dropped with the answer. Begin to read it before the handler answers, as in `const body = ctx.body()`, and await that in `waitUntil()`.
