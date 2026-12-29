---
"@expressots/cli": minor
---

In a v5 project `expressots g s <feature> <method>` writes the controller, its DTO and, the first time, the module, but no use case any more: each route is one file less. The controller answers what the use case answered. `expressots g usecase <name>` writes a use case for a route that does more than one thing. Use cases that a project has stay as they are, and v4 projects still get one from `g s`.
