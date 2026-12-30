---
"@expressots/cli": patch
---

`expressots costs` and `expressots scripts` do what they say, or say that they don't.

- **Prices:** `costs estimate` and `costs compare` use the prices that `costs pricing` shows: your own list where it has the provider, the built-in ones otherwise. Text, markdown and JSON (`priceSource`) say where they come from. A list with a missing or wrong price is not used, and a warning names the field. `estimate` and `optimize` no longer need a `package.json`.
- **`costs update`** ends with exit code 1 when it updated nothing. It names the address and its status, or the network error, and how to use your own prices.
- **`--format` and `--output`** work in every combination for `estimate` and `compare`, and JSON on stdout is only JSON.
- **`--region` and `--service`** have no effect on any price. They stay accepted, with a warning on stderr, and so do `--format` and `--output` on the other actions.
- **`scripts`** ends with the exit code of the first script that failed, and with 1 for a name that `package.json` does not have. The other scripts still run. Without a lock file it uses npm.
