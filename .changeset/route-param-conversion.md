---
"@expressots/adapter-express": patch
---

A path parameter reaches its handler in the type its own method declares.

`@param("id") id: number` asks for `req.params.id` as a number. In a build that emits decorator metadata (`tsc`, so every production build and every Jest run), each route's conversion was also added to all the routes the controller had declared before it. A route's parameters were then converted once more for every route declared after it, with that route's parameter types. With three routes taking a string, a number and a boolean, the first route's handler received `0` for `/by-name/abc`. Only the route declared last was right.

Each route now carries its own conversion and no other. A parameter is matched by its name, so `@param("id")` is converted to its declared type wherever it stands among the method's parameters. A route with no number or boolean path parameter carries no conversion at all.

What an upgrade can see: a handler that was handed a wrong value for a path parameter (a number where it declares a string, `NaN`, `0` or `false`) now gets the value that was sent, in the declared type.
