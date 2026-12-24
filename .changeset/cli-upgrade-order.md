---
"@expressots/cli": patch
---

`expressots upgrade` says where guards and interceptors run in another order in v5, and writes files that have several statements on one line.

- `unknown-code` blocks a route with two or more guards where one has a `priority` that is not a number in the code, such as one the constructor sets. `upgrade` took v4's default, so the guards could be written in the wrong order.
- `guard-status` names a route's guard that v4 asked before a guard of the controller. v5 asks the controller's first, so a caller both refuse gets the other refusal.
- `express-interceptor` (`changed`) names the routes that have guards and interceptors. v4 ran the interceptors first, so they saw the callers a guard refuses; in v5 they do not. A middleware does.
- Several imports, or a whole class, on one line are upgraded. That stopped with "Cannot find name" or "two edits overlap". Where two changes still meet, `unknown-code` names the file and says to run the formatter on it; the other modules move.
