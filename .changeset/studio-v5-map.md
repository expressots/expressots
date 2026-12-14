---
"@expressots/studio-agent": minor
"@expressots/micro": minor
---

ExpressoTS Studio draws its map of a v5 application from the application's own data. `serve()` from `@expressots/micro/node` hands an application's `describe()` to the Studio agent when it has one, as an application from `createApp()` in `@expressots/core/next` does. The agent's new `appDescription` option then gives Studio the routes with their controller, handler, guards and interceptors, and the architecture map: controllers, providers, modules, who needs whom, and the guards and interceptors as nodes. For a v5 application this is exact where reading the source would have to guess.
