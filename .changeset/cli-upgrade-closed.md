---
"@expressots/cli": minor
---

`expressots upgrade` names or blocks what would let a caller in that v4 refused:

- `shadowed-route` also compares the routes that move with each other, across modules and within one. v4 asks the controller imported last, v5 the one listed first; where another route would answer, the finding names both and the order of the list that keeps v4's answer. Two controllers with the same route block in the dry run too, not only in `--write` with EXP1009.
- A decorator of the project on a route, its controller, or the method of a guard or an interceptor blocks (`unknown-code`): v5 calls those with other arguments, so a check in it would never match.
- `auth-provider` quotes an `isInRole()` that asks more than the list of roles, with the routes it decides about, and names `permissionHierarchy`.
- Middleware whose code answers 401 or 403 counts as authentication, whatever its name. `middleware-dropped` lists every route that loses a middleware of a path, and says when one `Authenticator` stands for several ways to sign in.
- Accepting the loss of such middleware with `--without` no longer opens its routes: without an `Authenticator` their module stays on v4 and the exit status is 1.
- Middleware added behind an `if`, in a loop or by a helper is `express-middleware`, not `app-hook`.

It also always ends, where it could repeat for ever once the last module was moved by hand and something did not compile. `--write` then takes v4's empty class away. A source with a syntax error is named, with exit status 2, instead of "Every module is on v5 already", and so is a name `--without` does not know.
