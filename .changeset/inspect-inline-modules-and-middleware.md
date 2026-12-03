---
"@expressots/studio-agent": patch
"@expressots/studio": patch
"@expressots/cli": patch
---

`expressots inspect` reports the module and the middleware of an application as `expressots new` makes it.

For every new application, and for every template and example, it said "0 middleware, 0 modules". The scan counted a module only when it was given a name (`export const UserModule = CreateModule([...])`) and a middleware only when it was a class of the project. A new application has neither: its module is written where it is given to the container, `configContainer([CreateModule([AppController])])`, and its middleware is set up by calls such as `this.Middleware.applyPreset("api")`.

Both are reported now:

- **Modules with no name** are listed as `(inline)`, with the file and line of the `CreateModule(` call and the classes they list. A named module in their list stands for its members.
- **Middleware set up through the middleware service** is listed by what the call sets up (`preset api`, `parse`, `security`, `errorHandler`, the name of what is given to `add()`, the name given to `register()`), with the call as written, its file and line, and the scope `global` or `registered`. A preset is reported by its name: the report says what the source declares, not what the framework registers for it.
- A middleware class handed to `Middleware.add()` is reported with the scope `global`.

For an application built with `micro()` or `createMicroAPI()` the report still shows no routes: such an application registers them by calling functions, which the scan does not read. It now says so, under "Not in this report" and in a `notRead` member of the JSON report, where it used to print only zeroes.

In the JSON report these are new entries in `middleware` and `modules`, with new optional members: `call` and `line` on a middleware, `line` and `inline` on a module. Named modules gain `line`. `schemaVersion` stays 1: nothing was renamed or removed. A commented-out call or an example in a doc comment is not reported.

The Architecture Map of Studio draws what it drew: a box for each named module and a node for each middleware class. One detail of it can change: a class handed to `Middleware.add()` is marked as global from the scan, where it used to wait for the running application to say so.
