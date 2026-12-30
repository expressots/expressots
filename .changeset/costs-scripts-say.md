---
"@expressots/cli": patch
---

`expressots costs` and `expressots scripts` do what they say, or say that they don't.

- **Prices:** `costs estimate` and `costs compare` use the prices that `costs pricing` shows: your own list where it has the provider, the built-in ones otherwise. Text, markdown and JSON (`priceSource`) say where they come from. A list with a missing or wrong price is not used, and a warning names the field. `estimate` and `optimize` no longer need a `package.json`.
- **No network:** the only source by default is `local`, your own file. `api` and `remote` stay valid in `~/.expressots/config.json`, but no list is online, so they are no longer asked unless you name them. A settings file with the old defaults, which `expressots templates` of CLI 4 wrote, counts as the new default.
- **Your own file is read on every run.** It was kept for 6 hours, so an edited or deleted one went on with the old prices.
- **`costs update`** checks your own file. It ends with exit code 1 when there is none, and says how to make one, or when it is not valid, and names the field. For an address in your settings it names the status or the network error.
- **`costs compare`** shows what the cheapest provider saves against Heroku, and which one to take for simplicity or for control. These lines never appeared.
- **`--format` and `--output`** work in every combination for `estimate` and `compare`, and JSON on stdout is only JSON.
- **`--region` and `--service`** have no effect on any price. They stay accepted, with a warning on stderr, and so do `--format` and `--output` on the other actions.
- **`scripts`** ends with the exit code of the first script that failed, and with 1 for a name that `package.json` does not have. The other scripts still run. Without a lock file it uses npm.
