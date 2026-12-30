---
"@expressots/cli": patch
---

- `expressots generate` refuses a name that no class or file can be made of, such as `1users` or `user.profile`, before it writes anything. It says what is allowed and gives a command that works. The same goes for `--event`.
- `expressots generate handler` writes no `priority` unless you give one that is not the default (0 on v5, 100 on the v4 API). It wrote `priority: 10`.
- `expressots upgrade` names the install and format commands of the project's package manager. It said `npm install` in projects with pnpm, Yarn or Bun too.
- `expressots info` leaves out a line that has no value, instead of `Author: undefined`.
- `expressots studio --src` never had an effect. It is still accepted, and a warning on stderr says so.
