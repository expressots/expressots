---
"@expressots/cli": minor
---

`expressots generate` writes code that compiles, loses no file and doubles no class name:

- A v4 handler imports the class its event file exports, from where the file is: `g h EmailWelcome --event UserCreated` and `--event UserCreatedEvent` both import `UserCreatedEvent`.
- With `opinionated: false`, a name that `scaffoldSchematics` gives to two schematics is used by neither. With the starter's map, `g s user/find` wrote its four files to `find.useCases.ts`, and only the module was left; it now writes `find.controller.ts`, `find.usecase.ts`, `find.dto.ts` and `find.module.ts`. Names given to one schematic stay.
- A generated file no longer declares a name it imports, as `CreateModule` was after `g s order/create`: the folder goes in front, `OrderCreateModule`.
- With `opinionated: false`, the class name no longer decides the route. The first `create` is `/create`, as before; a second one, `bill/create`, is `/bill/create`, where it was `/billcreate`.
- When a class name is taken and there is no folder to put in front, `g` writes nothing, names the file that has the class, and prints a command that works. It wrote a second class of the same name.
