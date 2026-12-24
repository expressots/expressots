---
"@expressots/cli": patch
---

- With `opinionated: false`, `expressots g s user/create post` and `g c` write the route of the method: `@Post("/")` with a small `execute()`. The method was ignored and the class was empty. Without a method the class is empty, as before. Since the new controller answers one method, `g s user/create post` and `g s bill/create get` share `/create`.
- `expressots new` names the project before it installs. An install that failed left the template's name in `package.json`, and one that succeeded left it in `package-lock.json` and `bun.lock`.
