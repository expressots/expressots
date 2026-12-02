---
"@expressots/adapter-express": minor
"@expressots/core": minor
---

An application serves the controllers its modules list, and only those.

Until now every class decorated with `@controller` was served as soon as its file was loaded, whether or not a module given to `configContainer()` listed it. The module list had no say in which routes existed.

**This can stop an application from starting after the upgrade.** If a controller is loaded and no module lists it, the start is refused with `EXP4002`, which names the controller. Its routes would otherwise have turned into 404s without a word. There are three ways out, and the message gives all three:

- Add the controller to a module: `CreateModule([UserController])`, and give that module to `configContainer()`. This is what the templates, the examples and `expressots generate` have always done, so an application built that way is not affected.
- `configContainer(modules, { controllers: "listed" })`: serve the listed controllers and leave any other loaded controller out, without complaint. For a process that loads the controllers of more than one application, such as a test file that builds two.
- `configContainer(modules, { controllers: "discovered" })`: serve every loaded controller, as before.

`expressots check` reports the refusal with its code, so it can be caught in CI before a deploy.

`getModuleControllers(module)` is exported from `@expressots/core` and returns the controllers a module lists.
