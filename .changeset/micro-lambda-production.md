---
"@expressots/micro": patch
---

An application on AWS Lambda with no `NODE_ENV` answers errors as production: no unexpected error's message, and no close routes in a 404. Lambda does not set `NODE_ENV`, and `@expressots/micro` treated an unset one as development there, where `isProductionEnvironment()` in core already treats it as production since 4.5.0. The two now follow the same rule. `NODE_ENV=development` keeps the details in a local run.
