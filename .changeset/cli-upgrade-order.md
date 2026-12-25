---
"@expressots/cli": patch
---

`expressots upgrade` says where guards and interceptors run in another order in v5, and writes files that have several statements on one line.

- `unknown-code` blocks a route with two or more guards where the code does not tell the `priority` of one: its class or a base class sets it in code, has a decorator on the field, or gives `this` to other code while it is made, as in `Object.assign(this, options)`. `upgrade` took v4's default, so the guards could be written in the wrong order.
- `guard-status` names a guard of a route, `@RequireRoles()` and `@RequireAuthentication()` too, that v4 ran before a guard of the controller. v5 runs the controller's first: the same callers get in, but each guard runs for other callers than before. The fix keeps v4's order without leaving a route open.
- `express-interceptor` (`changed`) names the routes that have guards and interceptors. v4 ran the interceptors first, so they saw the callers a guard refuses; in v5 they do not. A middleware does.
- Several imports, or a whole class, on one line are upgraded. That stopped with "Cannot find name" or "two edits overlap". Where two changes still meet, `unknown-code` names the file and says to run the formatter on it; the other modules move.
