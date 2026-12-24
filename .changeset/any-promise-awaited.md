---
"@expressots/core": patch
"@expressots/micro": patch
"@expressots/adapter-express": patch
---

A result with a `then` is awaited like a promise, whatever its class, so an application works with any library's promises, also where a tool has replaced the global `Promise` or `Response`. In v5 this holds for all that `@expressots/core/next` calls; in v4 for lifecycle hooks, log transports, event handlers, upload filters and the condition of `unless()`.
